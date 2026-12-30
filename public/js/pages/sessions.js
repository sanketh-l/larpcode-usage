import * as UI from '../core.js';
import * as Charts from '../charts.js';

const VALID_FILTERS = ['all', 'root', 'subagent'];
const FILTER_VALUES = ['all', 'root', 'subagent'];
const SORT_OPTIONS = Object.freeze([
  { value: 'recent', label: 'Recent' },
  { value: 'tokens', label: 'Tokens' },
  { value: 'duration', label: 'Duration' },
  { value: 'messages', label: 'Responses' },
  { value: 'prompts', label: 'Prompts' },
  { value: 'errors', label: 'Errors' },
  { value: 'title', label: 'Title' }
]);
const TONE_CYCLE = ['clay', 'clay-mid', 'clay-light', 'clay-deep', 'indigo-soft', 'neutral'];
const TOOL_ICONS = Object.freeze({
  shell: 'terminal',
  files: 'file',
  agents: 'bot',
  skills: 'sparkles',
  web: 'globe',
  code: 'code',
  mcp: 'plug',
  other: 'tools'
});

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function numOrNull(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function cleanText(value) {
  return String(value ?? '').trim();
}

function plural(n, one) {
  return UI.pluralize(Number(n) || 0, one);
}

function isAbortError(err) {
  return !!(err && (err.name === 'AbortError' || err.code === 'ABORT_ERR'));
}

function normalizeSort(value) {
  const v = String(value ?? '');
  return SORT_OPTIONS.some((o) => o.value === v) ? v : 'recent';
}

function shortModel(id) {
  const s = String(id ?? '');
  const cut = s.lastIndexOf('/');
  return cut >= 0 ? (s.slice(cut + 1) || s) : s;
}

function sharePct(share) {
  const s = numOrNull(share);
  return s === null ? '—' : UI.fmtPct(Math.max(0, s) * 100, 1);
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

function tokenTotal(raw) {
  if (!isObject(raw)) return 0;
  const explicit = numOrNull(raw.total);
  if (explicit !== null) return Math.max(0, explicit);
  return UI.splitTokenMix(raw).reduce((sum, b) => sum + b.value, 0);
}

function sessionTotal(session) {
  const rowTotal = numOrNull(session && session.total);
  if (rowTotal !== null) return Math.max(0, rowTotal);
  return tokenTotal(session && session.tokens);
}

function countHtml(n) {
  const v = Math.max(0, Math.round(Number(n) || 0));
  return v > 0 ? UI.esc(UI.fmtInt(v)) : '<span class="se-zero">0</span>';
}

function errorsCell(errors) {
  const n = Math.max(0, Math.round(Number(errors) || 0));
  if (!n) return '<span class="se-zero">-</span>';
  return `<span class="badge badge--danger se-errbadge" title="${UI.esc(`${UI.fmtInt(n)} ${plural(n, 'error response')}`)}">${UI.esc(UI.fmtInt(n))}</span>`;
}

function finishBadgeHtml(finish) {
  const raw = cleanText(finish);
  if (!raw) return '<span class="se-finish se-finish--muted">No finish</span>';
  const key = raw.toLowerCase();
  if (key === 'stop' || key === 'tool-calls') {
    return `<span class="badge badge--neutral se-finish">${UI.esc(raw)}</span>`;
  }
  if (key === 'length') {
    return `<span class="badge badge--warn se-finish">${UI.esc(raw)}</span>`;
  }
  if (key === 'error' || key.includes('error')) {
    return `<span class="badge badge--danger se-finish">${UI.esc(raw)}</span>`;
  }
  return `<span class="se-finish se-finish--muted">${UI.esc(raw)}</span>`;
}

function errorBadgeHtml(rec) {
  if (!rec || rec.hasError !== true) return '';
  const type = cleanText(rec.errorType);
  const label = type || 'Error';
  const title = type ? `Error type: ${type}` : 'Response marked as error';
  return `<span class="badge badge--danger se-errbadge" title="${UI.esc(title)}">${UI.icon('alert', 12)}<span>${UI.esc(label)}</span></span>`;
}

function dotClassForStatus(status) {
  const s = cleanText(status).toLowerCase();
  const danger = s === 'error' || s === 'failed';
  const warn = !danger && (s === 'running' || s === 'pending' || s === 'unknown' || s === '');
  if (danger) return 'dot dot--danger';
  if (warn) return 'dot dot--warn';
  return 'dot';
}

function toolIconName(category) {
  const cat = cleanText(category);
  return Object.prototype.hasOwnProperty.call(TOOL_ICONS, cat) ? TOOL_ICONS[cat] : TOOL_ICONS.other;
}

function toolChipHtml(tool) {
  const t = isObject(tool) ? tool : {};
  const name = cleanText(t.name) || 'unknown';
  const status = cleanText(t.status) || 'unknown';
  const category = cleanText(t.category) || 'other';
  const skill = cleanText(t.skill);
  const title = `${name} · ${status}${skill ? ` · skill ${skill}` : ''}`;
  return `<span class="se-toolchip" title="${UI.esc(title)}">${UI.icon(toolIconName(category), 13)}<span class="se-toolchip__name">${UI.esc(name)}${skill ? `<span class="se-toolchip__skill">${UI.esc(skill)}</span>` : ''}</span><span class="${dotClassForStatus(status)}" aria-hidden="true"></span><span class="sr-only">${UI.esc(status)}</span></span>`;
}

function bucketBarHtml(raw) {
  const mix = UI.splitTokenMix(raw);
  const total = mix.reduce((sum, b) => sum + b.value, 0);
  if (!(total > 0)) return '';
  return mix.filter((b) => b.value > 0).map((b) => {
    const pct = (b.value / total) * 100;
    return `<span class="se-bucket se-bucket--${UI.esc(b.tone)}" style="width:${pct.toFixed(2)}%" title="${UI.esc(`${b.label}: ${UI.fmtInt(b.value)} tokens`)}"></span>`;
  }).join('');
}

function createPageRoot() {
  const root = document.createElement('div');
  root.className = 'page-stack';
  root.dataset.page = 'sessions';
  return root;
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

function readOffline(ctx) {
  const status = typeof ctx.getStatus === 'function' ? ctx.getStatus() : null;
  return !!(status && status.source && status.source.readable === false && status.source.syncing !== true);
}

function buildSessionsUrl(range, state) {
  const usp = new URLSearchParams();
  usp.set('range', range || 'all');
  usp.set('filter', VALID_FILTERS.includes(state.filter) ? state.filter : 'all');
  usp.set('sort', normalizeSort(state.sort));
  usp.set('project', state.project || 'all');
  const q = cleanText(state.q);
  if (q) usp.set('q', q);
  return `/api/sessions?${usp.toString()}`;
}

function countSummary(data, sessions) {
  const total = numOrNull(data && data.total) ?? sessions.length;
  let roots = 0;
  let subs = 0;
  for (const s of sessions) {
    if (s && s.isSubagent === true) subs += 1;
    else roots += 1;
  }
  const rootCount = numOrNull(data && data.rootCount) ?? roots;
  const subCount = numOrNull(data && data.subagentCount) ?? subs;
  return `${UI.fmtInt(total)} ${plural(total, 'session')} · ${UI.fmtInt(rootCount)} root · ${UI.fmtInt(subCount)} ${plural(subCount, 'subagent')}`;
}

function buildProjectOptions(sessions, selected) {
  const map = new Map();
  for (const s of sessions) {
    const id = cleanText(s && s.projectId);
    if (!id || map.has(id)) continue;
    const label = cleanText(s.project) || id;
    map.set(id, { id, label });
  }
  const opts = [...map.values()].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));
  if (selected && selected !== 'all' && !map.has(selected)) opts.push({ id: selected, label: selected });
  return opts;
}

function buildToolbarHtml(projects, state) {
  const projectOpts = [
    `<option value="all"${state.project === 'all' ? ' selected' : ''}>All projects</option>`,
    ...projects.map((p) => `<option value="${UI.esc(p.id)}"${p.id === state.project ? ' selected' : ''}>${UI.esc(p.label)}</option>`)
  ].join('');
  const sortOpts = SORT_OPTIONS.map((o) => `<option value="${UI.esc(o.value)}"${o.value === state.sort ? ' selected' : ''}>${UI.esc(o.label)}</option>`).join('');
  return `
    <section class="se-toolbar" aria-label="Session search and filters">
      <div class="se-controls">
        <label class="se-search">
          <span class="se-search__icon" aria-hidden="true">${UI.icon('search', 16)}</span>
          <input type="search" class="input se-search__input" name="q" value="${UI.esc(state.q)}" placeholder="Search title, session ID, agent, model, project." aria-label="Search sessions" autocomplete="off" spellcheck="false" enterkeyhint="search">
        </label>
        <div class="se-control se-control--filter">
          <span class="se-control__label">Type</span>
          <div class="se-filter"></div>
        </div>
        <label class="se-control">
          <span class="se-control__label">Project</span>
          <select class="select se-select se-select--project" aria-label="Filter by project">${projectOpts}</select>
        </label>
        <label class="se-control">
          <span class="se-control__label">Sort</span>
          <select class="select se-select se-select--sort" aria-label="Sort sessions">${sortOpts}</select>
        </label>
      </div>
    </section>`;
}

function renderSessionRow(s, maxTokens, index) {
  const folio = String(Math.max(0, Number(index) || 0) + 1).padStart(2, '0');
  const branchHtml = s.isSubagent === true
    ? '<span class="se-session__branch se-session__branch--sub" aria-hidden="true">&#8627;</span>'
    : `<span class="se-session__branch" aria-hidden="true">${UI.esc(folio)}</span>`;
  const id = cleanText(s.id);
  const title = cleanText(s.title);
  const isSub = s.isSubagent === true;
  const active = s.active === true;
  const archived = s.archived === true;
  const agent = cleanText(s.agent);
  const projectLabel = cleanText(s.project) || cleanText(s.projectId) || 'Unknown project';
  const projectPath = cleanText(s.path);
  const projectTitle = projectPath && projectPath !== projectLabel ? `${projectLabel} · ${projectPath}` : projectLabel;
  const ts = numOrNull(s.startedAt) ?? numOrNull(s.createdAt) ?? numOrNull(s.updatedAt);
  const records = Math.max(0, Math.round(Number(s.records) || 0));
  const prompts = Math.max(0, Math.round(Number(s.prompts) || 0));
  const errors = Math.max(0, Math.round(Number(s.errors) || 0));
  const toolCalls = Math.max(0, Math.round(Number(s.toolCalls) || 0));
  const total = sessionTotal(s);
  const share = maxTokens > 0 ? Math.max(0, Math.min(100, (total / maxTokens) * 100)) : 0;
  const tokenTitle = `${UI.fmtInt(total)} ${plural(total, 'token')}`;
  const meterTitle = maxTokens > 0
    ? `Share of largest session in view: ${UI.fmtPct((total / maxTokens) * 100, 1)} (${UI.fmtInt(total)} of ${UI.fmtInt(maxTokens)} tokens)`
    : 'No token share available';

  const titleHtml = title
    ? `<span class="se-session__title truncate" title="${UI.esc(title)}">${UI.esc(title)}</span>`
    : '<span class="se-session__title se-session__title--untitled truncate">Untitled session</span>';
  const badges = [
    UI.badge(isSub ? 'Subagent' : 'Root', isSub ? 'indigo' : 'clay'),
    active ? UI.badge('Active', 'good') : '',
    archived ? '<span class="badge se-badge-archived">Archived</span>' : ''
  ].filter(Boolean).join('');
  const startedHtml = ts !== null
    ? `<span class="se-started" title="${UI.esc(UI.fmtDateTime(ts))}"><span>${UI.esc(UI.fmtDateShort(ts))}</span><span class="num">${UI.esc(UI.fmtTime(ts))}</span></span>`
    : '<span class="se-zero">-</span>';
  const rowLabel = `${title || 'Untitled session'} · ${isSub ? 'Subagent' : 'Root'} · ${UI.fmtInt(records)} ${plural(records, 'response')} · ${UI.fmtTokens(total)} tokens`;

  return `
    <tr class="is-clickable se-row${isSub ? ' se-row--sub' : ''}" data-session-id="${UI.esc(id)}">
      <td class="se-cell se-cell-session">
        <span class="se-session">
          ${branchHtml}
          <span class="se-session__body">
            <span class="se-session__titleline"><button type="button" class="se-rowopen" aria-label="${UI.esc(`Open session ${rowLabel}`)}">${titleHtml}</button><span class="se-session__badges">${badges}</span></span>
            <span class="se-session__sub">
              <span class="se-session__id mono truncate" title="${UI.esc(id)}">${UI.esc(id)}</span>
              ${agent ? `<span class="se-session__agent truncate" title="${UI.esc(agent)}">${UI.icon('bot', 12)}<span>${UI.esc(agent)}</span></span>` : ''}
            </span>
          </span>
        </span>
      </td>
      <td class="se-cell se-cell-project">
        <span class="se-project" title="${UI.esc(projectTitle)}">
          <span class="se-project__label truncate">${UI.esc(projectLabel)}</span>
          ${projectPath && projectPath !== projectLabel ? `<span class="se-project__path mono truncate">${UI.esc(projectPath)}</span>` : ''}
        </span>
      </td>
      <td class="se-cell">${startedHtml}</td>
      <td class="se-cell num">${countHtml(records)}</td>
      <td class="se-cell num">${countHtml(prompts)}</td>
      <td class="se-cell num se-cell-tokens">
        <span class="se-tokens">
          <span class="se-tokens__num" title="${UI.esc(tokenTitle)}">${UI.esc(UI.fmtTokens(total))}</span>
          <span class="meter se-tokens__meter" title="${UI.esc(meterTitle)}" aria-hidden="true"><span class="meter__fill" style="width:${share.toFixed(2)}%"></span></span>
        </span>
      </td>
      <td class="se-cell num">${errorsCell(errors)}</td>
      <td class="se-cell num">${countHtml(toolCalls)}</td>
    </tr>`;
}

function buildListEmptyState(range, state, onClearFilters, ctx) {
  const hasFilters = !!cleanText(state.q) || state.filter !== 'all' || state.project !== 'all';
  if (hasFilters) {
    return UI.emptyState({
      icon: 'filter',
      title: 'No sessions match these filters',
      message: 'Try a different search, type, or project — or clear the filters to see every session in this range.',
      actionLabel: 'Clear filters',
      onAction: onClearFilters
    });
  }
  if (range !== 'all') {
    return UI.emptyState({
      icon: 'clock',
      title: 'No sessions in this range',
      message: 'Nothing was recorded in the selected time range. Show all time to see earlier sessions.',
      actionLabel: 'Show all time',
      onAction: () => { if (typeof ctx.setRange === 'function') ctx.setRange('all'); }
    });
  }
  return UI.emptyState({
    icon: 'sessions',
    title: 'No sessions yet',
    message: 'Sessions appear here after LarpCode writes assistant responses to its local database. Run a sync to import your history.',
    actionLabel: 'Sync now',
    onAction: () => { ctx.refresh({ sync: true }); }
  });
}

async function renderList(container, ctx) {
  const offline = readOffline(ctx);
  ctx.setActions(UI.rangeSegment(ctx));
  const state = {
    q: cleanText(ctx.params.q),
    filter: VALID_FILTERS.includes(ctx.params.filter) ? ctx.params.filter : 'all',
    project: cleanText(ctx.params.project) || 'all',
    sort: normalizeSort(ctx.params.sort)
  };
  const initialRange = typeof ctx.getRange === 'function' ? ctx.getRange() : 'all';
  const allUrl = buildSessionsUrl('all', { filter: 'all', project: 'all', sort: 'recent', q: '' });
  const listUrl = buildSessionsUrl(initialRange, state);
  let allData;
  let data;
  try {
    if (listUrl === allUrl) {
      allData = await ctx.api(allUrl, { signal: ctx.signal });
      data = allData;
    } else {
      const results = await Promise.all([
        ctx.api(allUrl, { signal: ctx.signal }),
        ctx.api(listUrl, { signal: ctx.signal })
      ]);
      allData = results[0];
      data = results[1];
    }
  } catch (err) {
    if (isAbortError(err) || !ctx.isCurrent()) return;
    throw err;
  }
  if (!ctx.isCurrent()) return;
  if (!isObject(allData)) throw new Error('Sessions response was empty.');
  if (!isObject(data)) throw new Error('Sessions response was empty.');

  const projectOptions = buildProjectOptions(asArray(allData.sessions).filter(isObject), state.project);
  const root = createPageRoot();
  if (offline) root.appendChild(buildOfflineBanner(ctx));

  const toolbarWrap = document.createElement('div');
  toolbarWrap.innerHTML = buildToolbarHtml(projectOptions, state).trim();
  const toolbarEl = toolbarWrap.firstElementChild;
  if (!toolbarEl) throw new Error('Sessions controls could not be built.');
  root.appendChild(toolbarEl);

  const searchInput = toolbarEl.querySelector('.se-search__input');
  const filterHost = toolbarEl.querySelector('.se-filter');
  const projectSelect = toolbarEl.querySelector('.se-select--project');
  const sortSelect = toolbarEl.querySelector('.se-select--sort');

  const listbar = document.createElement('div');
  listbar.className = 'se-listbar';
  listbar.innerHTML = '<p class="se-count" role="status" aria-live="polite" aria-atomic="true">Loading sessions…</p><span class="se-busy" hidden><span class="se-busy__spinner" aria-hidden="true"></span><span>Updating</span></span>';
  const countEl = listbar.querySelector('.se-count');
  const busyEl = listbar.querySelector('.se-busy');
  root.appendChild(listbar);

  const listHost = document.createElement('div');
  listHost.className = 'se-list-host';
  root.appendChild(listHost);

  let debounceTimer = null;
  let reloadAbort = null;
  let seq = 0;

  function setBusy(on) {
    if (busyEl) busyEl.hidden = !on;
    listHost.classList.toggle('is-busy', !!on);
    listHost.setAttribute('aria-busy', on ? 'true' : 'false');
  }

  function syncUrl() {
    const usp = new URLSearchParams();
    if (state.q) usp.set('q', state.q);
    if (state.filter !== 'all') usp.set('filter', state.filter);
    if (state.project !== 'all') usp.set('project', state.project);
    if (state.sort !== 'recent') usp.set('sort', state.sort);
    const qs = usp.toString();
    const hash = qs ? `#/sessions?${qs}` : '#/sessions';
    try {
      if (typeof history !== 'undefined' && typeof history.replaceState === 'function') {
        history.replaceState(null, '', hash);
      }
    } catch { /* URL state is best-effort */ }
    const next = {};
    for (const [k, v] of usp) next[k] = v;
    for (const key of Object.keys(ctx.params)) delete ctx.params[key];
    Object.assign(ctx.params, next);
  }

  function updateTableFrame() {
    const frame = listHost.querySelector('.se-tableframe');
    const wrap = frame ? frame.querySelector('.se-table-wrap') : null;
    if (!frame || !wrap) return;
    const maxScroll = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
    const scrollable = maxScroll > 1;
    frame.classList.toggle('is-scrollable', scrollable);
    frame.classList.toggle('is-at-start', !scrollable || wrap.scrollLeft <= 1);
    frame.classList.toggle('is-at-end', !scrollable || wrap.scrollLeft >= maxScroll - 1);
    const prefix = 'se';
    frame.style.setProperty(`--${prefix}-edge-r`, `${Math.max(0, wrap.offsetWidth - wrap.clientWidth)}px`);
    frame.style.setProperty(`--${prefix}-edge-b`, `${Math.max(0, wrap.offsetHeight - wrap.clientHeight)}px`);
  }

  let frameRaf = 0;
  function scheduleTableFrame() {
    if (frameRaf) return;
    frameRaf = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(() => { frameRaf = 0; updateTableFrame(); })
      : 0;
    if (!frameRaf) updateTableFrame();
  }

  function renderSection(nextData, rangeForEmpty) {
    const sessions = asArray(nextData && nextData.sessions).filter(isObject);
    countEl.textContent = countSummary(nextData, sessions);
    if (!sessions.length) {
      listHost.replaceChildren(buildListEmptyState(rangeForEmpty, state, clearFilters, ctx));
      return;
    }
    let maxTokens = 0;
    for (const s of sessions) {
      const total = sessionTotal(s);
      if (total > maxTokens) maxTokens = total;
    }
    const rows = sessions.map((s, i) => renderSessionRow(s, maxTokens, i)).join('');
    listHost.innerHTML = `
      <div class="se-tableframe">
        <div class="table-wrap se-table-wrap" role="region" aria-label="Sessions table" tabindex="0">
          <table class="table se-table" aria-label="Sessions">
            <thead>
              <tr>
                <th scope="col">Session</th>
                <th scope="col">Project</th>
                <th scope="col">Started</th>
                <th scope="col" class="num">Responses</th>
                <th scope="col" class="num">Prompts</th>
                <th scope="col" class="num">Tokens</th>
                <th scope="col" class="num">Errors</th>
                <th scope="col" class="num">Tools</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>`;
    updateTableFrame();
    scheduleTableFrame();
  }

  function clearFilters() {
    state.q = '';
    state.filter = 'all';
    state.project = 'all';
    if (searchInput) searchInput.value = '';
    if (projectSelect) projectSelect.value = 'all';
    if (filterHost) {
      Array.from(filterHost.querySelectorAll('.seg__btn')).forEach((btn, i) => {
        btn.setAttribute('aria-pressed', String(FILTER_VALUES[i] === 'all'));
      });
    }
    syncUrl();
    reload();
    if (searchInput && typeof searchInput.focus === 'function') searchInput.focus();
  }

  async function reload() {
    const my = ++seq;
    if (reloadAbort) reloadAbort.abort();
    const controller = new AbortController();
    reloadAbort = controller;
    setBusy(true);
    const rangeNow = typeof ctx.getRange === 'function' ? ctx.getRange() : 'all';
    const url = buildSessionsUrl(rangeNow, state);
    let nextData;
    try {
      nextData = await ctx.api(url, { signal: controller.signal });
    } catch (err) {
      if (isAbortError(err)) return;
      if (!ctx.isCurrent() || my !== seq) return;
      if (reloadAbort === controller) reloadAbort = null;
      setBusy(false);
      countEl.textContent = 'Couldn’t update sessions';
      listHost.replaceChildren(UI.errorState(err, () => { reload(); }));
      return;
    }
    if (reloadAbort === controller) reloadAbort = null;
    if (!ctx.isCurrent() || my !== seq) return;
    if (!isObject(nextData)) {
      setBusy(false);
      countEl.textContent = 'Couldn’t update sessions';
      listHost.replaceChildren(UI.errorState(new Error('The sessions response was empty.'), () => { reload(); }));
      return;
    }
    setBusy(false);
    renderSection(nextData, rangeNow);
  }

  if (filterHost) {
    filterHost.appendChild(UI.segmented({
      options: [
        { value: 'all', label: 'All' },
        { value: 'root', label: 'Root' },
        { value: 'subagent', label: 'Subagents' }
      ],
      value: state.filter,
      ariaLabel: 'Session type',
      onChange: (v) => {
        state.filter = VALID_FILTERS.includes(v) ? v : 'all';
        syncUrl();
        reload();
      }
    }));
  }

  if (searchInput) {
    searchInput.addEventListener('input', () => {
      state.q = searchInput.value.trim();
      syncUrl();
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        reload();
      }, 250);
    });
    searchInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      reload();
    });
  }

  if (projectSelect) {
    projectSelect.addEventListener('change', () => {
      state.project = projectSelect.value || 'all';
      syncUrl();
      reload();
    });
  }

  if (sortSelect) {
    sortSelect.addEventListener('change', () => {
      state.sort = normalizeSort(sortSelect.value);
      syncUrl();
      reload();
    });
  }

  listHost.addEventListener('click', (event) => {
    const target = event.target;
    const row = target && typeof target.closest === 'function' ? target.closest('tr.se-row[data-session-id]') : null;
    if (!row || !listHost.contains(row)) return;
    const id = row.getAttribute('data-session-id');
    if (id) ctx.navigate('sessions', { session: id });
  });

  listHost.addEventListener('scroll', scheduleTableFrame, true);
  window.addEventListener('resize', scheduleTableFrame);

  ctx.onCleanup(() => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (reloadAbort) {
      reloadAbort.abort();
      reloadAbort = null;
    }
    if (frameRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frameRaf);
    frameRaf = 0;
    listHost.removeEventListener('scroll', scheduleTableFrame, true);
    window.removeEventListener('resize', scheduleTableFrame);
  });

  syncUrl();
  renderSection(data, initialRange);
  container.replaceChildren(root);
}

function statTile({ label, value, meta = '', title = '', sm = false, danger = false }) {
  const tileCls = `stat se-stat${danger ? ' se-stat--danger' : ''}`;
  const valueCls = `stat__value num${sm ? ' se-stat__value--sm' : ''}`;
  return `
    <div class="${tileCls}"${title ? ` title="${UI.esc(title)}"` : ''}>
      <span class="stat__label">${UI.esc(label)}</span>
      <span class="${valueCls}">${UI.esc(value)}</span>
      ${meta ? `<span class="stat__meta">${UI.esc(meta)}</span>` : ''}
    </div>`;
}

function renderChildCard(child) {
  const cid = cleanText(child.id);
  const title = cleanText(child.title) || 'Untitled session';
  const agent = cleanText(child.agent);
  const tokens = numOrNull(child.total) ?? 0;
  const records = Math.max(0, Math.round(Number(child.records) || 0));
  const startedAt = numOrNull(child.startedAt);
  const href = `#/sessions?session=${encodeURIComponent(cid)}`;
  const metaHtml = agent
    ? `<span class="se-child__agent truncate" title="${UI.esc(agent)}">${UI.icon('bot', 13)}<span>${UI.esc(agent)}</span></span>`
    : `<span class="se-child__agent truncate" title="${UI.esc(cid)}"><span class="mono">${UI.esc(cid)}</span></span>`;
  const stats = [
    `<span>${UI.esc(UI.fmtTokens(tokens))} tokens</span>`,
    `<span>${UI.esc(UI.fmtInt(records))} ${UI.esc(plural(records, 'response'))}</span>`,
    startedAt !== null ? `<span>${UI.esc(UI.fmtDateShort(startedAt))}</span>` : ''
  ].filter(Boolean).join('');
  return `
    <a class="se-child" href="${UI.esc(href)}" title="${UI.esc(`Open ${title}`)}">
      <span class="se-child__top">
        <span class="se-child__title truncate">${UI.esc(title)}</span>
        ${UI.icon('chevronRight', 15)}
      </span>
      <span class="se-child__meta">${metaHtml}</span>
      <span class="se-child__stats">${stats}</span>
    </a>`;
}

function buildBreakCard({ title, meta = '', items, options = {}, emptyMessage, formatValue }) {
  const card = document.createElement('section');
  card.className = 'card se-break-card';
  const head = document.createElement('div');
  head.className = 'card__head';
  const h = document.createElement('h2');
  h.className = 'card__title';
  h.textContent = title;
  const m = document.createElement('span');
  m.className = 'se-card__meta';
  m.textContent = meta;
  head.append(h, m);
  const body = document.createElement('div');
  body.className = 'se-break-card__body';
  card.append(head, body);
  Charts.barRows(body, Object.assign({}, options, {
    items,
    formatValue,
    emptyMessage
  }));
  return card;
}

function kvRow(label, valueHtml, rowClass = '') {
  return `<div class="se-kv__row${rowClass ? ` ${rowClass}` : ''}"><dt>${UI.esc(label)}</dt><dd class="se-kv__val">${valueHtml}</dd></div>`;
}

function drawerIdRow(label, value, copyLabel) {
  const v = cleanText(value);
  const copy = v
    ? `<button type="button" class="btn btn--icon btn--ghost btn--sm" data-copy="${UI.esc(v)}" aria-label="${UI.esc(copyLabel)}" title="${UI.esc(copyLabel)}">${UI.icon('copy', 14)}</button>`
    : '';
  return `<div class="se-idrow"><span class="se-idrow__label">${UI.esc(label)}</span><span class="se-idrow__value mono" title="${UI.esc(v)}">${UI.esc(v || '—')}</span>${copy}</div>`;
}

function buildRecordDrawer(ctx, sessionId, rec) {
  const r = isObject(rec) ? rec : {};
  const rid = cleanText(r.id);
  const createdAt = numOrNull(r.createdAt);
  const completedAt = numOrNull(r.completedAt);
  const ttftMs = numOrNull(r.ttftMs);
  const durationMs = numOrNull(r.durationMs);
  const firstTokenAt = createdAt !== null && ttftMs !== null && ttftMs >= 0 ? createdAt + ttftMs : null;
  const total = numOrNull(r.total) ?? tokenTotal(r.tokens);
  const none = '<span class="se-kv__none">—</span>';
  const textVal = (value, mono = false) => {
    const s = cleanText(value);
    if (!s) return none;
    return mono ? `<span class="mono">${UI.esc(s)}</span>` : UI.esc(s);
  };

  const mix = UI.splitTokenMix(r.tokens);
  const tokenRows = mix.map((b) => {
    const pct = total > 0 ? (b.value / total) * 100 : null;
    return `<div class="se-kv__row"><dt>${UI.esc(b.label)}</dt><dd class="se-kv__val"><span class="num">${UI.esc(UI.fmtInt(b.value))}</span>${pct !== null ? `<span class="se-kv__sub">${UI.esc(UI.fmtPct(pct, 1))}</span>` : ''}</dd></div>`;
  }).join('');
  const totalRow = kvRow('Total', `<span class="num">${UI.esc(UI.fmtInt(total))}</span>`, 'se-kv__row--total');

  const timingRows = [
    kvRow('Created', createdAt !== null ? UI.esc(UI.fmtDateTime(createdAt)) : none),
    kvRow('Completed', completedAt !== null ? UI.esc(UI.fmtDateTime(completedAt)) : none),
    kvRow('First token', firstTokenAt !== null ? `${UI.esc(UI.fmtDateTime(firstTokenAt))}<span class="se-kv__sub">derived from TTFT</span>` : none),
    kvRow('Duration', durationMs !== null && durationMs >= 0 ? UI.esc(UI.fmtMs(durationMs)) : none),
    kvRow('TTFT', ttftMs !== null && ttftMs >= 0 ? UI.esc(UI.fmtMs(ttftMs)) : none),
    kvRow('Output speed', fmtTps(r.outputTps) === '—' ? none : UI.esc(fmtTps(r.outputTps)))
  ].join('');

  const variant = cleanText(r.variant);
  const agent = cleanText(r.agent);
  const hasError = r.hasError === true;
  const errorType = cleanText(r.errorType);
  const cost = numOrNull(r.cost);
  const responseRows = [
    kvRow('Model', textVal(r.model, true)),
    kvRow('Provider', textVal(r.provider)),
    kvRow('Variant', variant ? `<span class="badge badge--neutral">${UI.esc(variant)}</span>` : none),
    kvRow('Agent', agent ? `<span class="se-agentchip">${UI.icon('bot', 13)}<span>${UI.esc(agent)}</span></span>` : none),
    kvRow('Finish', finishBadgeHtml(r.finish)),
    kvRow('Has error', hasError
      ? `<span class="badge badge--danger se-errbadge">${UI.icon('alert', 12)}<span>Yes</span></span>`
      : '<span class="badge badge--neutral">No</span>'),
    kvRow('Error type', textVal(errorType, true)),
    kvRow('Recorded cost', cost !== null ? `<span class="num">${UI.esc(UI.fmtCost(cost))}</span>` : none)
  ].join('');

  const tools = asArray(r.tools).filter(isObject);
  const toolsHtml = tools.length
    ? `<ul class="se-drawer__tools">${tools.map((tool) => {
      const name = cleanText(tool.name) || 'unknown';
      const status = cleanText(tool.status) || 'unknown';
      const category = cleanText(tool.category) || 'other';
      const skill = cleanText(tool.skill);
      return `<li class="se-drawer-tool">
        <span class="se-drawer-tool__icon" aria-hidden="true">${UI.icon(toolIconName(category), 14)}</span>
        <span class="se-drawer-tool__name mono">${UI.esc(name)}${skill ? `<span class="se-drawer-tool__skill">${UI.esc(skill)}</span>` : ''}</span>
        <span class="se-drawer-tool__meta"><span class="${dotClassForStatus(status)}" aria-hidden="true"></span><span>${UI.esc(status)}</span><span>·</span><span>${UI.esc(category)}</span></span>
      </li>`;
    }).join('')}</ul>`
    : '<p class="se-drawer__none">No tools invoked in this response.</p>';

  const exportUrl = UI.downloadUrl('/api/export', { type: 'records', session: sessionId, format: 'csv' });
  const wrap = document.createElement('div');
  wrap.className = 'se-drawer';
  wrap.innerHTML = `
    <section class="se-drawer__section">
      <h3 class="se-drawer__heading">Identifiers</h3>
      <div class="se-idrows">
        ${drawerIdRow('Record', rid, 'Copy record ID')}
        ${drawerIdRow('Session', sessionId, 'Copy session ID')}
      </div>
    </section>
    <section class="se-drawer__section">
      <h3 class="se-drawer__heading">Tokens</h3>
      <dl class="se-kv">${tokenRows}${totalRow}</dl>
    </section>
    <section class="se-drawer__section">
      <h3 class="se-drawer__heading">Timing</h3>
      <dl class="se-kv">${timingRows}</dl>
    </section>
    <section class="se-drawer__section">
      <h3 class="se-drawer__heading">Response</h3>
      <dl class="se-kv">${responseRows}</dl>
    </section>
    <section class="se-drawer__section">
      <h3 class="se-drawer__heading"><span>Tools</span><span class="se-drawer__count">${UI.esc(UI.fmtInt(tools.length))}</span></h3>
      ${toolsHtml}
    </section>
    <div class="se-drawer__footer">
      <button type="button" class="btn btn--primary se-drawer__open">${UI.icon('records', 15)}<span>Open in Records</span></button>
      <a class="btn btn--ghost se-drawer__export" href="${UI.esc(exportUrl)}" download title="Export this session's records as CSV">${UI.icon('download', 15)}<span>Export CSV</span></a>
    </div>`;

  const openBtn = wrap.querySelector('.se-drawer__open');
  if (openBtn) {
    openBtn.addEventListener('click', () => {
      if (typeof ctx.closeDrawer === 'function') ctx.closeDrawer();
      ctx.navigate('records', { session: sessionId, record: rid });
    });
  }
  return wrap;
}

function openRecordDrawer(ctx, sessionId, rec, index) {
  const createdAt = numOrNull(rec && rec.createdAt);
  const model = cleanText(rec && rec.model);
  const subtitleParts = [];
  if (model) subtitleParts.push(shortModel(model));
  if (createdAt !== null) subtitleParts.push(UI.fmtDateTime(createdAt));
  ctx.openDrawer({
    kicker: 'Session turn',
    title: index ? `Response #${index}` : 'Response',
    subtitle: subtitleParts.join(' · '),
    width: 460,
    content: buildRecordDrawer(ctx, sessionId, rec)
  });
}

/* ------------------------------------------------------------------ */
/* Detail view                                                         */
/* ------------------------------------------------------------------ */

function buildAllSessionsButton(ctx) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn--sm';
  btn.innerHTML = `${UI.icon('chevronLeft', 15)}<span>All sessions</span>`;
  btn.addEventListener('click', () => ctx.navigate('sessions'));
  return btn;
}

function buildSessionHeader(session, parent) {
  const id = cleanText(session.id) || 'unknown';
  const title = cleanText(session.title);
  const displayTitle = title || 'Untitled session';
  const isSub = session.isSubagent === true;
  const active = session.active === true;
  const archived = session.archived === true;
  const projectLabel = cleanText(session.project) || cleanText(session.projectId) || 'Unknown project';
  const projectPath = cleanText(session.path);
  const projectTitle = projectPath && projectPath !== projectLabel ? `${projectLabel} · ${projectPath}` : projectLabel;
  const badges = [
    UI.badge(isSub ? 'Subagent' : 'Root', isSub ? 'indigo' : 'clay'),
    active ? UI.badge('Active', 'good') : '',
    archived ? '<span class="badge se-badge-archived">Archived</span>' : ''
  ].filter(Boolean).join('');

  let parentHtml = '';
  if (isObject(parent) && cleanText(parent.id)) {
    const pid = cleanText(parent.id);
    const pTitle = cleanText(parent.title) || pid;
    const phref = `#/sessions?session=${encodeURIComponent(pid)}`;
    parentHtml = `<a class="se-parentlink" href="${UI.esc(phref)}" title="${UI.esc(`Open parent session: ${pTitle}`)}">${UI.icon('arrowLeft', 14)}<span class="se-parentlink__label">Parent:</span><span class="se-parentlink__title truncate">${UI.esc(pTitle)}</span></a>`;
  }

  const head = document.createElement('header');
  head.className = 'se-head';
  head.innerHTML = `
    <nav class="se-crumb" aria-label="Breadcrumb">
      <a class="se-crumb__link" href="#/sessions">${UI.icon('chevronLeft', 14)}<span>Sessions</span></a>
      <span class="se-crumb__sep" aria-hidden="true">/</span>
      <span class="se-crumb__current truncate" aria-current="page">${UI.esc(displayTitle)}</span>
    </nav>
    <div class="se-head__title-row">
      <h2 class="se-title${title ? '' : ' se-title--untitled'}">${UI.esc(displayTitle)}</h2>
      <div class="se-head__badges">${badges}</div>
    </div>
    <div class="se-head__meta">
      <span class="se-idwrap">
        <span class="se-id mono" title="${UI.esc(`Session ID: ${id}`)}">${UI.esc(id)}</span>
        <button type="button" class="btn btn--icon btn--ghost se-copy" data-copy="${UI.esc(id)}" aria-label="Copy session ID" title="Copy session ID">${UI.icon('copy', 15)}</button>
      </span>
      <span class="se-projectmeta" title="${UI.esc(projectTitle)}">
        ${UI.icon('folder', 14)}
        <span class="se-projectmeta__label">${UI.esc(projectLabel)}</span>
        ${projectPath && projectPath !== projectLabel ? `<span class="se-projectmeta__path mono">${UI.esc(projectPath)}</span>` : ''}
      </span>
      ${parentHtml}
    </div>`;
  return head;
}

function detailTokens(data) {
  const session = isObject(data.session) ? data.session : {};
  const totals = isObject(data.totals) ? data.totals : {};
  const tokens = isObject(totals.tokens) ? totals.tokens : (isObject(session.tokens) ? session.tokens : {});
  const total = numOrNull(totals.total) ?? numOrNull(session.total) ?? tokenTotal(tokens);
  return { tokens, total: Math.max(0, total) };
}

function buildDetailStats(data) {
  const session = isObject(data.session) ? data.session : {};
  const totals = isObject(data.totals) ? data.totals : {};
  const { tokens, total: totalTokens } = detailTokens(data);
  const records = asArray(data.records).filter(isObject);
  const tools = asArray(data.tools).filter(isObject);
  const promptTimes = asArray(data.promptTimes).filter((t) => numOrNull(t) !== null);

  const responses = Math.max(0, Math.round(Number(numOrNull(totals.records) ?? numOrNull(session.records) ?? records.length) || 0));
  const prompts = Math.max(0, Math.round(Number(numOrNull(totals.prompts) ?? numOrNull(session.prompts) ?? promptTimes.length) || 0));
  const cost = numOrNull(totals.cost) ?? numOrNull(session.cost) ?? 0;
  let calcErrors = 0;
  let calcToolCalls = 0;
  let durSum = 0;
  let durCount = 0;
  for (const r of records) {
    if (r.hasError === true) calcErrors += 1;
    calcToolCalls += asArray(r.tools).length;
    const d = numOrNull(r.durationMs);
    if (d !== null && d >= 0) {
      durSum += d;
      durCount += 1;
    }
  }
  const errors = Math.max(0, Math.round(Number(numOrNull(totals.errors) ?? numOrNull(session.errors) ?? calcErrors) || 0));
  const toolCalls = Math.max(0, Math.round(Number(numOrNull(totals.toolCalls) ?? numOrNull(session.toolCalls) ?? calcToolCalls) || 0));
  const avgMs = durCount > 0 ? durSum / durCount : null;
  const cacheRead = Math.max(0, numOrNull(tokens.cacheRead) ?? 0);
  const cacheHit = totalTokens > 0 ? (cacheRead / totalTokens) * 100 : null;

  const startedAt = numOrNull(session.startedAt) ?? numOrNull(session.createdAt) ?? numOrNull(session.updatedAt);
  const endedAt = numOrNull(session.endedAt);
  let durationMs = numOrNull(session.durationMs);
  if (startedAt !== null && endedAt !== null) durationMs = endedAt - startedAt;
  if (durationMs !== null && durationMs < 0) durationMs = null;
  const nowMs = numOrNull(data.now);

  const tokenFull = UI.fmtInt(totalTokens);
  const tokenShort = UI.fmtTokens(totalTokens);
  const avgText = avgMs !== null ? UI.fmtMs(Math.round(avgMs)) : '—';
  const tiles = [
    statTile({
      label: 'Total tokens',
      value: tokenShort,
      meta: tokenShort === tokenFull ? 'recorded for this session' : `${tokenFull} exact`,
      title: `${tokenFull} ${plural(totalTokens, 'token')}`
    }),
    statTile({
      label: 'Responses',
      value: UI.fmtInt(responses),
      meta: `assistant ${plural(responses, 'response')}`
    }),
    statTile({
      label: 'Prompts',
      value: UI.fmtInt(prompts),
      meta: `user ${plural(prompts, 'prompt')}`
    }),
    statTile({
      label: 'Recorded cost',
      value: UI.fmtCost(cost),
      meta: 'reported by LarpCode',
      title: `${UI.fmtCost(cost)} recorded cost`
    }),
    statTile({
      label: 'Errors',
      value: UI.fmtInt(errors),
      meta: errors > 0 ? `error ${plural(errors, 'response')}` : 'no error responses',
      title: errors > 0 ? `${UI.fmtInt(errors)} ${plural(errors, 'response')} marked as error` : 'No error responses',
      danger: errors > 0
    }),
    statTile({
      label: 'Tool calls',
      value: UI.fmtInt(toolCalls),
      meta: `${UI.fmtInt(tools.length)} ${plural(tools.length, 'tool')}`
    }),
    statTile({
      label: 'Avg response',
      value: avgText,
      meta: avgMs !== null ? `over ${UI.fmtInt(durCount)} timed ${plural(durCount, 'response')}` : 'no timed responses',
      title: avgMs !== null
        ? `Average response duration ${avgText} across ${UI.fmtInt(durCount)} ${plural(durCount, 'response')} with a recorded duration`
        : 'No response durations recorded'
    }),
    statTile({
      label: 'Cache hit',
      value: cacheHit !== null ? UI.fmtPct(cacheHit, 1) : '—',
      meta: cacheHit !== null ? `${UI.fmtTokens(cacheRead)} cached tokens` : 'no tokens recorded',
      title: cacheHit !== null
        ? `${UI.fmtPct(cacheHit, 1)} cache hit rate: ${UI.fmtInt(cacheRead)} cache-read tokens of ${UI.fmtInt(totalTokens)} total`
        : 'No tokens recorded'
    }),
    statTile({
      label: 'Duration',
      value: durationMs !== null ? UI.fmtDuration(durationMs) : '—',
      meta: durationMs !== null ? 'first to last response' : 'no timed responses',
      title: durationMs !== null ? `First to last response: ${UI.fmtMs(durationMs)}` : 'No response timestamps recorded'
    }),
    statTile({
      label: 'Started',
      value: startedAt !== null ? UI.fmtDateTime(startedAt) : '—',
      meta: startedAt !== null ? UI.fmtRelative(startedAt, nowMs ?? Date.now()) : 'start time unknown',
      title: startedAt !== null ? `Session started ${UI.fmtDateTime(startedAt)}` : 'Start time unknown',
      sm: true
    })
  ];
  return tiles.join('');
}

function buildMixCard(tokens, totalTokens) {
  const mix = UI.splitTokenMix(tokens);
  const card = document.createElement('section');
  card.className = 'card se-mix';
  card.innerHTML = `
    <div class="card__head">
      <h2 class="card__title">Token mix</h2>
      <span class="se-card__meta">${UI.esc(`${UI.fmtInt(totalTokens)} ${plural(totalTokens, 'token')} across 5 buckets`)}</span>
    </div>
    <div class="se-mix__chart"></div>
    <p class="se-mix__note"></p>`;
  const chartEl = card.querySelector('.se-mix__chart');
  const noteEl = card.querySelector('.se-mix__note');
  Charts.stackedBar(chartEl, {
    segments: mix,
    height: 14,
    showLegend: true,
    formatValue: (v) => UI.fmtTokens(v),
    ariaLabel: 'Token mix by bucket'
  });
  const parts = mix.filter((b) => b.value > 0).map((b) => `${b.label} ${UI.fmtInt(b.value)}`);
  if (parts.length) {
    noteEl.textContent = `Exact bucket counts — ${parts.join(' · ')}`;
  } else {
    noteEl.hidden = true;
  }
  return card;
}

function toolTokenMap(records) {
  const map = new Map();
  for (const r of records) {
    const total = Math.max(0, numOrNull(r.total) ?? tokenTotal(r.tokens));
    const names = new Set();
    for (const t of asArray(r.tools)) {
      if (!isObject(t)) continue;
      names.add(cleanText(t.name) || 'unknown');
    }
    for (const name of names) {
      map.set(name, (map.get(name) || 0) + total);
    }
  }
  return map;
}

function buildBreakdownGrid(data) {
  const { total: totalTokens } = detailTokens(data);
  const records = asArray(data.records).filter(isObject);
  const models = asArray(data.models).filter(isObject);
  const agents = asArray(data.agents).filter(isObject);
  const tools = asArray(data.tools).filter(isObject);
  const toolTokens = toolTokenMap(records);

  const modelItems = models.map((m, i) => {
    const id = cleanText(m.id) || 'unknown';
    const tokens = Math.max(0, numOrNull(m.tokens) ?? 0);
    const recs = Math.max(0, Math.round(Number(m.records) || 0));
    const share = Math.max(0, numOrNull(m.share) ?? (totalTokens > 0 ? tokens / totalTokens : 0));
    const shareStr = UI.fmtPct(share * 100, 1);
    const cut = id.lastIndexOf('/');
    return {
      id,
      label: shortModel(id) || 'unknown',
      sublabel: cut > 0 ? id.slice(0, cut) : '',
      value: tokens,
      tone: TONE_CYCLE[i % TONE_CYCLE.length],
      meta: `${shareStr} · ${UI.fmtInt(recs)} ${plural(recs, 'response')}`,
      title: `${id}: ${UI.fmtInt(tokens)} ${plural(tokens, 'token')} (${shareStr}) across ${UI.fmtInt(recs)} ${plural(recs, 'response')}`
    };
  });

  const agentItems = agents.map((a, i) => {
    const name = cleanText(a.agent) || 'unknown';
    const tokens = Math.max(0, numOrNull(a.tokens) ?? 0);
    const recs = Math.max(0, Math.round(Number(a.records) || 0));
    const share = Math.max(0, numOrNull(a.share) ?? (totalTokens > 0 ? tokens / totalTokens : 0));
    const shareStr = UI.fmtPct(share * 100, 1);
    return {
      id: name,
      label: name,
      value: tokens,
      tone: TONE_CYCLE[i % TONE_CYCLE.length],
      meta: `${shareStr} · ${UI.fmtInt(recs)} ${plural(recs, 'response')}`,
      title: `${name}: ${UI.fmtInt(tokens)} ${plural(tokens, 'token')} (${shareStr}) across ${UI.fmtInt(recs)} ${plural(recs, 'response')}`
    };
  });

  const toolItems = tools.map((t, i) => {
    const name = cleanText(t.name) || 'unknown';
    const calls = Math.max(0, Math.round(Number(t.calls) || 0));
    const tok = Math.max(0, toolTokens.get(name) ?? 0);
    return {
      id: name,
      label: name,
      value: calls,
      tone: TONE_CYCLE[i % TONE_CYCLE.length],
      meta: `${UI.fmtTokens(tok)} tok`,
      title: `${name}: ${UI.fmtInt(calls)} ${plural(calls, 'call')} · ${UI.fmtInt(tok)} ${plural(tok, 'token')} across responses that invoked this tool`
    };
  });
  const totalCalls = toolItems.reduce((sum, it) => sum + it.value, 0);

  const grid = document.createElement('div');
  grid.className = 'se-breakdown';
  grid.append(
    buildBreakCard({
      title: 'Models',
      meta: `${UI.fmtInt(modelItems.length)} ${plural(modelItems.length, 'model')}`,
      items: modelItems,
      options: { formatValue: (v) => UI.fmtTokens(v) },
      emptyMessage: 'No models recorded for this session'
    }),
    buildBreakCard({
      title: 'Agents',
      meta: `${UI.fmtInt(agentItems.length)} ${plural(agentItems.length, 'agent')}`,
      items: agentItems,
      options: { formatValue: (v) => UI.fmtTokens(v) },
      emptyMessage: 'No agents recorded for this session'
    }),
    buildBreakCard({
      title: 'Tools',
      meta: `${UI.fmtInt(totalCalls)} ${plural(totalCalls, 'call')}`,
      items: toolItems,
      options: { formatValue: (v) => `${UI.fmtInt(v)} ${plural(v, 'call')}` },
      emptyMessage: 'No tools invoked in this session'
    })
  );
  return grid;
}

function metricHtml(label, value, title) {
  return `<span class="se-turn__metric"${title ? ` title="${UI.esc(title)}"` : ''}><span class="se-turn__metric-label">${UI.esc(label)}</span><span class="se-turn__metric-val num">${UI.esc(value)}</span></span>`;
}

function buildTimelineEvents(records, promptTimes) {
  const ordered = records.map((rec, i) => ({ rec, i, t: numOrNull(rec.createdAt) }));
  ordered.sort((a, b) => {
    if (a.t === null && b.t === null) return a.i - b.i;
    if (a.t === null) return -1;
    if (b.t === null) return 1;
    return a.t - b.t || a.i - b.i;
  });

  const byId = new Map();
  const events = [];
  ordered.forEach((entry, pos) => {
    const index = pos + 1;
    const rid = cleanText(entry.rec.id) || `record-${index}`;
    byId.set(rid, { rec: entry.rec, index });
    events.push({ kind: 'record', t: entry.t, index, rid, rec: entry.rec });
  });
  promptTimes.forEach((raw, order) => {
    const t = numOrNull(raw);
    if (t !== null) events.push({ kind: 'prompt', t, order });
  });
  events.sort((a, b) => {
    if (a.t !== b.t) return a.t - b.t;
    if (a.kind !== b.kind) return a.kind === 'prompt' ? -1 : 1;
    if (a.kind === 'record') return a.index - b.index;
    return a.order - b.order;
  });
  return { events, byId };
}

function renderPromptItem(ev) {
  const full = UI.fmtDateTime(ev.t);
  return `
    <li class="se-prompt">
      <span class="se-prompt__label">Prompt sent</span>
      <span class="se-prompt__line" aria-hidden="true"></span>
      <time class="se-prompt__time num" datetime="${UI.esc(isoAttr(ev.t))}" title="${UI.esc(`Prompt sent ${full}`)}">${UI.esc(UI.fmtTime(ev.t))}</time>
    </li>`;
}

function renderTurnItem(ev) {
  const rec = ev.rec;
  const rid = ev.rid;
  const createdAt = numOrNull(rec.createdAt);
  const model = cleanText(rec.model);
  const modelShort = shortModel(model);
  const variant = cleanText(rec.variant);
  const showVariant = !!variant && variant.toLowerCase() !== 'default';
  const agent = cleanText(rec.agent);
  const total = Math.max(0, numOrNull(rec.total) ?? tokenTotal(rec.tokens));
  const tokens = isObject(rec.tokens) ? rec.tokens : {};
  const outTok = Math.max(0, numOrNull(tokens.output) ?? 0);
  const durationMs = numOrNull(rec.durationMs);
  const ttftMs = numOrNull(rec.ttftMs);
  const tools = asArray(rec.tools).filter(isObject);
  const timeTitle = createdAt !== null ? UI.fmtDateTime(createdAt) : 'Time not recorded';
  const timeHtml = createdAt !== null
    ? `<time class="se-turn__time num" datetime="${UI.esc(isoAttr(createdAt))}" title="${UI.esc(timeTitle)}">${UI.esc(UI.fmtTime(createdAt))}</time>`
    : '<span class="se-turn__time num">—</span>';
  const aria = `Response #${ev.index}, ${timeTitle}${modelShort ? `, ${modelShort}` : ''}. Open details.`;

  const metrics = [
    metricHtml('Output', UI.fmtTokens(outTok), `${UI.fmtInt(outTok)} output ${plural(outTok, 'token')}`),
    metricHtml(
      'Duration',
      durationMs !== null && durationMs >= 0 ? UI.fmtMs(durationMs) : '—',
      durationMs !== null && durationMs >= 0 ? `Response duration ${UI.fmtMs(durationMs)}` : 'Duration not recorded'
    ),
    metricHtml(
      'TTFT',
      ttftMs !== null && ttftMs >= 0 ? UI.fmtMs(ttftMs) : '—',
      ttftMs !== null && ttftMs >= 0 ? `Time to first token ${UI.fmtMs(ttftMs)}` : 'Time to first token not recorded'
    ),
    metricHtml('Speed', fmtTps(rec.outputTps), fmtTps(rec.outputTps) === '—' ? 'Output speed not recorded' : `Output speed ${fmtTps(rec.outputTps)}`)
  ].join('');

  const toolsHtml = tools.length
    ? `<span class="se-turn__tools">${tools.map(toolChipHtml).join('')}</span>`
    : '<span class="se-turn__notools">No tools invoked</span>';
  const bottom = (agent || tools.length)
    ? `<span class="se-turn__bottom">
        ${agent ? `<span class="se-agentchip" title="${UI.esc(`Agent: ${agent}`)}">${UI.icon('bot', 13)}<span class="truncate">${UI.esc(agent)}</span></span>` : ''}
        ${toolsHtml}
      </span>`
    : '';

  return `
    <li class="se-turn-item">
      <button type="button" class="se-turn" data-record-id="${UI.esc(rid)}" aria-haspopup="dialog" aria-label="${UI.esc(aria)}">
        <span class="se-turn__index" aria-hidden="true">${UI.esc(String(ev.index))}.</span>
        <span class="se-turn__body">
          <span class="se-turn__top">
            ${timeHtml}
            <span class="se-turn__model mono" title="${UI.esc(model || 'Model not recorded')}">${UI.esc(modelShort || 'Unknown model')}</span>
            ${showVariant ? `<span class="badge badge--neutral se-turn__variant">${UI.esc(variant)}</span>` : ''}
            <span class="se-turn__badges">${errorBadgeHtml(rec)}${finishBadgeHtml(rec.finish)}</span>
            <span class="se-turn__open" aria-hidden="true"><span>Details</span>${UI.icon('chevronRight', 13)}</span>
          </span>
          <span class="se-turn__mid">
            <span class="se-turn__tokens">
              <span class="se-turn__tokennum num" title="${UI.esc(`${UI.fmtInt(total)} ${plural(total, 'token')}`)}">${UI.esc(UI.fmtTokens(total))}</span>
              <span class="se-turn__tokenslabel">tokens</span>
              <span class="se-minibar" aria-hidden="true">${bucketBarHtml(rec.tokens)}</span>
            </span>
            <span class="se-turn__metrics">${metrics}</span>
          </span>
          ${bottom}
        </span>
      </button>
    </li>`;
}

function buildTimelineCard(ctx, data, sessionId) {
  const session = isObject(data.session) ? data.session : {};
  const totals = isObject(data.totals) ? data.totals : {};
  const records = asArray(data.records).filter(isObject);
  const promptTimes = asArray(data.promptTimes);

  const responseCount = Math.max(records.length, Math.round(Number(numOrNull(totals.records) ?? numOrNull(session.records) ?? records.length) || 0));
  const promptCount = Math.max(0, Math.round(Number(numOrNull(totals.prompts) ?? numOrNull(session.prompts) ?? promptTimes.length) || 0));
  const subParts = [
    `${UI.fmtInt(responseCount)} ${plural(responseCount, 'response')}`,
    `${UI.fmtInt(promptCount)} ${plural(promptCount, 'prompt')}`,
    'oldest first'
  ];

  const card = document.createElement('section');
  card.className = 'card se-timeline-card';
  card.innerHTML = `
    <div class="card__head se-timeline__head">
      <div class="se-timeline__heading">
        <h2 class="card__title se-timeline__title" id="se-timeline-title">Turn timeline</h2>
        <p class="se-timeline__sub">${UI.esc(subParts.join(' · '))}</p>
      </div>
      ${records.length ? '<span class="se-card__meta">Select a response to open its details</span>' : ''}
    </div>`;

  if (!records.length) {
    const empty = document.createElement('div');
    empty.className = 'se-timeline-empty';
    empty.appendChild(UI.emptyState({
      icon: 'records',
      title: 'No assistant responses recorded for this session yet',
      message: 'Prompt timestamps and response turns will appear here once LarpCode records an assistant response for this session. You can still review any stored prompts in Records.',
      actionLabel: 'Open in Records',
      onAction: () => ctx.navigate('records', { session: sessionId })
    }));
    card.appendChild(empty);
    return card;
  }

  const { events, byId } = buildTimelineEvents(records, promptTimes);
  const ol = document.createElement('ol');
  ol.className = 'se-turns';
  ol.setAttribute('aria-label', 'Session turns, oldest first');
  ol.innerHTML = events.map((ev) => (ev.kind === 'prompt' ? renderPromptItem(ev) : renderTurnItem(ev))).join('');
  ol.addEventListener('click', (event) => {
    const target = event.target;
    const btn = target && typeof target.closest === 'function' ? target.closest('button.se-turn[data-record-id]') : null;
    if (!btn || !ol.contains(btn)) return;
    const hit = byId.get(btn.getAttribute('data-record-id') || '');
    if (!hit) return;
    openRecordDrawer(ctx, sessionId, hit.rec, hit.index);
  });
  card.appendChild(ol);
  return card;
}

async function renderDetail(container, ctx, sessionId) {
  const offline = readOffline(ctx);
  ctx.setActions(buildAllSessionsButton(ctx));

  let data;
  try {
    data = await ctx.api(`/api/sessions/${encodeURIComponent(sessionId)}`, { signal: ctx.signal });
  } catch (err) {
    if (isAbortError(err) || !ctx.isCurrent()) return;
    if (err && err.status === 404) {
      const root = createPageRoot();
      if (offline) root.appendChild(buildOfflineBanner(ctx));
      root.appendChild(UI.emptyState({
        icon: 'search',
        title: 'Session not found',
        message: 'It may not be in the ledger yet.',
        actionLabel: 'Back to sessions',
        onAction: () => ctx.navigate('sessions')
      }));
      container.replaceChildren(root);
      return;
    }
    throw err;
  }
  if (!ctx.isCurrent()) return;
  if (!isObject(data) || !isObject(data.session)) {
    throw new Error('The session response was empty.');
  }

  const session = data.session;
  const sessionKey = cleanText(session.id) || sessionId;
  const root = createPageRoot();
  if (offline) root.appendChild(buildOfflineBanner(ctx));
  root.appendChild(buildSessionHeader(session, data.parent));

  const { tokens, total: totalTokens } = detailTokens(data);
  const statsEl = document.createElement('div');
  statsEl.className = 'stat-row se-stats';
  statsEl.setAttribute('aria-label', 'Session summary');
  statsEl.innerHTML = buildDetailStats(data);
  root.appendChild(statsEl);

  const children = asArray(session.children).filter((c) => isObject(c) && cleanText(c.id));
  if (children.length) {
    const sec = document.createElement('section');
    sec.className = 'se-children';
    sec.setAttribute('aria-labelledby', 'se-children-title');
    sec.innerHTML = `
      <div class="se-children__head">
        <h2 class="se-children__title" id="se-children-title">Subagent sessions</h2>
        <span class="se-children__count">${UI.esc(`${UI.fmtInt(children.length)} ${plural(children.length, 'subagent')}`)}</span>
      </div>
      <div class="se-children__grid">${children.map(renderChildCard).join('')}</div>`;
    root.appendChild(sec);
  }

  root.appendChild(buildMixCard(tokens, totalTokens));
  root.appendChild(buildBreakdownGrid(data));
  root.appendChild(buildTimelineCard(ctx, data, sessionKey));

  container.replaceChildren(root);
}

export async function render(container, ctx) {
  const params = ctx && isObject(ctx.params) ? ctx.params : {};
  const sessionId = cleanText(params.session);
  if (sessionId) return renderDetail(container, ctx, sessionId);
  return renderList(container, ctx);
}

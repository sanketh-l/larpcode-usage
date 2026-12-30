import * as UI from '../core.js';
import * as Charts from '../charts.js';

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const CATEGORY_META = Object.freeze({
  shell: { label: 'Shell', icon: 'terminal' },
  files: { label: 'Files', icon: 'file' },
  agents: { label: 'Agents', icon: 'bot' },
  skills: { label: 'Skills', icon: 'sparkles' },
  web: { label: 'Web', icon: 'globe' },
  code: { label: 'Code execution', icon: 'code' },
  mcp: { label: 'MCP', icon: 'plug' },
  other: { label: 'Other', icon: 'circle' }
});

const TOOL_SORTS = Object.freeze([
  { value: 'calls', label: 'Calls' },
  { value: 'tokens', label: 'Tokens' },
  { value: 'errors', label: 'Errors' }
]);

const RANGE_LABELS = Object.freeze({
  all: 'All time',
  '30d': 'Last 30 days',
  '7d': 'Last 7 days',
  today: 'Today'
});

const BADGE_TONES = new Set(['neutral', 'clay', 'indigo', 'good', 'warn', 'danger']);

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function numOrNull(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function num(value, fallback = 0) {
  const n = numOrNull(value);
  return n === null ? fallback : n;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function plural(n, one, many) {
  return UI.pluralize(Number(n) || 0, one, many);
}

function clampPct(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

function shareText(fraction, digits = 1) {
  const n = numOrNull(fraction);
  return n === null ? '—' : UI.fmtPct(n * 100, digits);
}

function fixed(value, digits) {
  const n = numOrNull(value);
  return n === null ? '—' : n.toFixed(digits);
}

function fmtRate(tps) {
  const n = numOrNull(tps);
  if (n === null) return '—';
  return (Math.round(n * 10) / 10).toFixed(1);
}

function nameCompare(a, b) {
  const x = String(a ?? '');
  const y = String(b ?? '');
  return x < y ? -1 : x > y ? 1 : 0;
}

function categoryMeta(raw) {
  const rawKey = String(raw ?? '').trim().toLowerCase();
  const known = rawKey === 'other' || Object.prototype.hasOwnProperty.call(CATEGORY_META, rawKey);
  const key = known ? rawKey : 'other';
  const base = CATEGORY_META[key];
  let label = base.label;
  if (!known && rawKey) label = rawKey.charAt(0).toUpperCase() + rawKey.slice(1);
  return { key, label, icon: base.icon };
}

function badgeEl(text, tone = 'neutral', title = '') {
  const safeTone = BADGE_TONES.has(tone) ? tone : 'neutral';
  const badge = el('span', `badge tl-badge badge--${safeTone}`, text);
  if (title) badge.title = title;
  return badge;
}

function makeShareBar(fraction, { label = '', large = false, extra = '' } = {}) {
  const f = numOrNull(fraction);
  const pct = clampPct(f === null ? 0 : f * 100);
  const text = label || `Share: ${UI.fmtPct(pct, 1)}`;
  const bar = el('div', `tl-share${large ? ' tl-share--lg' : ''}${extra ? ` ${extra}` : ''}`);
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', text);
  bar.title = text;
  const fill = el('span', 'tl-share__fill');
  fill.style.width = `${pct.toFixed(2)}%`;
  bar.appendChild(fill);
  return bar;
}

function numericCell(value, title = '') {
  const td = el('td', 'num');
  if (value === null) {
    const dash = el('span', 'tl-none', '—');
    dash.title = 'Not available';
    td.appendChild(dash);
  } else {
    td.textContent = UI.fmtInt(value);
    if (title) td.title = title;
  }
  return td;
}

function statusCell(value, { tone, zeroTitle, titleOne, titleMany }) {
  const td = el('td', 'num');
  const box = el('div', 'tl-badge-cell');
  const count = value === null ? 0 : Math.max(0, Math.round(value));
  if (value !== null && count > 0) {
    box.appendChild(badgeEl(
      UI.fmtInt(count),
      tone,
      `${UI.fmtInt(count)} ${plural(count, titleOne, titleMany)}`
    ));
  } else {
    const dash = el('span', 'tl-none', '—');
    dash.title = zeroTitle || 'None';
    box.appendChild(dash);
  }
  td.appendChild(box);
  return td;
}

function makeCardHead(titleText, titleId, subText) {
  const head = el('div', 'card__head tl-card__head');
  const heading = el('div', 'tl-card__heading');
  const title = el('h2', 'card__title', titleText);
  title.id = titleId;
  const sub = el('p', 'tl-card__sub', subText || '');
  heading.append(title, sub);
  head.appendChild(heading);
  return { head, sub };
}

function makeTable(extraClass, columns) {
  const table = el('table', `table tl-table ${extraClass}`);
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const col of columns) {
    const th = el('th', col.num ? 'num' : '', col.label);
    th.scope = 'col';
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  table.appendChild(tbody);
  return { table, tbody };
}

/* ------------------------------------------------------------------ */
/* Offline banner                                                      */
/* ------------------------------------------------------------------ */

function buildOfflineBanner(ctx) {
  const banner = document.createElement('div');
  banner.className = 'banner banner--warn';
  banner.setAttribute('role', 'status');
  banner.innerHTML = `${UI.icon('alert', 16)}<span>LarpCode source is offline — showing the saved ledger.</span><button type="button" class="link" data-open-settings>Open Settings</button>`;
  const btn = banner.querySelector('button');
  if (btn) btn.addEventListener('click', () => ctx.navigate('settings'));
  return banner;
}

/* ------------------------------------------------------------------ */
/* 1. Summary ledger strip                                             */
/* ------------------------------------------------------------------ */

function statTile({ label, value, meta = '', title = '', tone = '' }) {
  const toneCls = tone === 'primary' || tone === 'alert' ? ` tl-stat--${tone}` : '';
  const tile = el('div', `stat tl-stat${toneCls}`);
  tile.appendChild(el('span', 'stat__label', label));
  const val = el('span', 'stat__value tl-stat__value', value);
  if (title) val.title = title;
  tile.appendChild(val);
  if (meta) tile.appendChild(el('span', 'stat__meta tl-stat__meta', meta));
  return tile;
}

function buildStats(data, rangeLabel) {
  const totals = data.totals && typeof data.totals === 'object' ? data.totals : {};
  const toolCalls = numOrNull(totals.toolCalls);
  const records = numOrNull(totals.records);
  const recordsWithTools = numOrNull(totals.recordsWithTools);
  const avgTools = numOrNull(totals.avgToolsPerRecord);
  const errors = numOrNull(totals.errors);
  const tiles = [];

  if (toolCalls !== null) {
    tiles.push(statTile({
      label: 'Tool calls',
      value: UI.fmtInt(toolCalls),
      meta: records !== null
        ? `across ${UI.fmtInt(records)} ${plural(records, 'response', 'responses')}`
        : rangeLabel,
      title: `${UI.fmtInt(toolCalls)} tool calls · ${rangeLabel}`,
      tone: 'primary'
    }));
  }
  if (records !== null) {
    tiles.push(statTile({
      label: 'Responses',
      value: UI.fmtInt(records),
      meta: 'all in range',
      title: `${UI.fmtInt(records)} assistant responses · ${rangeLabel}`
    }));
  }
  if (recordsWithTools !== null) {
    tiles.push(statTile({
      label: 'Responses with tools',
      value: UI.fmtInt(recordsWithTools),
      meta: records !== null && records > 0
        ? `${shareText(recordsWithTools / records, 1)} of responses`
        : 'no responses in range',
      title: `${UI.fmtInt(recordsWithTools)} responses invoked at least one tool · ${rangeLabel}`
    }));
  }
  if (avgTools !== null) {
    tiles.push(statTile({
      label: 'Avg tools per response',
      value: fixed(avgTools, 2),
      meta: 'tool calls ÷ responses',
      title: `${fixed(avgTools, 2)} tool calls per response on average · ${rangeLabel}`
    }));
  }
  if (errors !== null) {
    const errorCount = Math.max(0, Math.round(errors));
    const meta = errorCount > 0
      ? (records !== null && records > 0 ? `${shareText(errorCount / records, 1)} of responses` : 'error responses')
      : 'no error responses';
    tiles.push(statTile({
      label: 'Errors',
      value: UI.fmtInt(errorCount),
      meta,
      title: `${UI.fmtInt(errorCount)} ${plural(errorCount, 'error response', 'error responses')} · ${rangeLabel}`,
      tone: errorCount > 0 ? 'alert' : ''
    }));
  }

  if (!tiles.length) return null;
  const row = el('section', 'stat-row tl-stats');
  row.setAttribute('aria-label', `${rangeLabel} tool and agent summary`);
  for (const tile of tiles) row.appendChild(tile);
  return row;
}

/* ------------------------------------------------------------------ */
/* 2. Toolbar + sortable tool ledger                                   */
/* ------------------------------------------------------------------ */

function makeToolRow(tool, totalCalls) {
  const name = String(tool.name ?? 'unknown');
  const meta = categoryMeta(tool.category);
  const calls = numOrNull(tool.calls);
  const tokens = numOrNull(tool.tokens);
  const records = numOrNull(tool.records);
  const sessions = numOrNull(tool.sessions);
  const errors = numOrNull(tool.errors);
  const running = numOrNull(tool.running);
  const shareCalls = numOrNull(tool.shareCalls)
    ?? (totalCalls > 0 && calls !== null ? calls / totalCalls : 0);
  const shareTokens = numOrNull(tool.shareTokens) ?? 0;

  const row = document.createElement('tr');
  row.className = 'tl-tool';

  const toolTd = document.createElement('td');
  const toolBox = el('div', 'tl-tool-cell');
  const nameEl = el('span', 'mono tl-mono tl-tool-name', name);
  nameEl.title = name;
  toolBox.appendChild(nameEl);
  toolTd.appendChild(toolBox);
  row.appendChild(toolTd);

  const categoryTd = document.createElement('td');
  categoryTd.appendChild(badgeEl(meta.label, 'neutral', `Category: ${meta.label}`));
  row.appendChild(categoryTd);

  const callsTd = el('td', 'num');
  const callsMetric = el('div', 'tl-metric');
  const callsVal = el('span', 'tl-metric__value', calls === null ? '—' : UI.fmtInt(calls));
  if (calls !== null) callsVal.title = `${UI.fmtInt(calls)} ${plural(calls, 'tool call', 'tool calls')}`;
  callsMetric.appendChild(callsVal);
  callsMetric.appendChild(makeShareBar(shareCalls, {
    label: `${name}: ${shareText(shareCalls, 1)} of all tool calls`
  }));
  callsTd.appendChild(callsMetric);
  row.appendChild(callsTd);

  const tokensTd = el('td', 'num');
  const tokensMetric = el('div', 'tl-metric');
  const tokensVal = el('span', 'tl-metric__value', tokens === null ? '—' : UI.fmtTokens(tokens));
  if (tokens !== null) tokensVal.title = `${UI.fmtTokensFull(tokens)} tokens`;
  tokensMetric.appendChild(tokensVal);
  tokensMetric.appendChild(makeShareBar(shareTokens, {
    label: `${name}: ${shareText(shareTokens, 1)} of tokens in range`
  }));
  tokensTd.appendChild(tokensMetric);
  row.appendChild(tokensTd);

  row.appendChild(numericCell(
    records,
    records === null ? '' : `${UI.fmtInt(records)} ${plural(records, 'response', 'responses')} invoked this tool`
  ));
  row.appendChild(numericCell(
    sessions,
    sessions === null ? '' : `${UI.fmtInt(sessions)} distinct ${plural(sessions, 'session', 'sessions')}`
  ));

  row.appendChild(statusCell(errors, {
    tone: 'danger',
    zeroTitle: 'No tool call errors',
    titleOne: 'tool call error',
    titleMany: 'tool call errors'
  }));
  row.appendChild(statusCell(running, {
    tone: 'warn',
    zeroTitle: 'No calls running',
    titleOne: 'call still running',
    titleMany: 'calls still running'
  }));
  return row;
}

function compareToolEntries(a, b, mode) {
  const A = a.tool;
  const B = b.tool;
  let diff = 0;
  if (mode === 'tokens') diff = num(B.tokens) - num(A.tokens);
  else if (mode === 'errors') diff = num(B.errors) - num(A.errors);
  else diff = num(B.calls) - num(A.calls);
  if (diff !== 0) return diff;
  if (mode !== 'calls') {
    const callsDiff = num(B.calls) - num(A.calls);
    if (callsDiff !== 0) return callsDiff;
  }
  if (mode !== 'tokens') {
    const tokensDiff = num(B.tokens) - num(A.tokens);
    if (tokensDiff !== 0) return tokensDiff;
  }
  return nameCompare(A.name, B.name) || (a.index - b.index);
}

function buildToolsSection(tools, totalCalls, range, rangeLabel, ctx) {
  const section = el('section', 'tl-tools');
  section.setAttribute('aria-labelledby', 'tl-tools-title');
  const count = tools.length;

  const toolbar = el('div', 'tl-toolbar');
  const head = el('div', 'tl-toolbar__head');
  const title = el('h2', 'tl-toolbar__title', 'Tool ledger');
  title.id = 'tl-tools-title';
  const sub = el('p', 'tl-card__sub tl-toolbar__sub', count
    ? `${UI.fmtInt(count)} ${plural(count, 'tool', 'tools')} · ${UI.fmtInt(totalCalls)} ${plural(totalCalls, 'call', 'calls')} · ${rangeLabel}`
    : `No tool calls in this range · ${rangeLabel}`);
  head.append(title, sub);

  const sortWrap = el('div', 'tl-sort');
  const sortLabel = el('label', 'tl-sort__label', 'Sort by');
  sortLabel.htmlFor = 'tl-tool-sort';
  const select = el('select', 'select select--sm tl-sort__select');
  select.id = 'tl-tool-sort';
  select.setAttribute('aria-label', 'Sort tools by');
  select.setAttribute('aria-controls', 'tl-tools-body');
  for (const option of TOOL_SORTS) {
    const opt = document.createElement('option');
    opt.value = option.value;
    opt.textContent = option.label;
    select.appendChild(opt);
  }
  select.value = 'calls';
  const live = el('span', 'sr-only', 'Sorted by calls, highest first');
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  sortWrap.append(sortLabel, select, live);
  toolbar.append(head, sortWrap);
  section.appendChild(toolbar);

  const card = el('div', `card tl-card tl-tools-card${count ? ' card--flush' : ''}`);
  const { table, tbody } = makeTable('tl-tools-table', [
    { label: 'Tool' },
    { label: 'Category' },
    { label: 'Calls', num: true },
    { label: 'Tokens', num: true },
    { label: 'Responses', num: true },
    { label: 'Sessions', num: true },
    { label: 'Errors', num: true },
    { label: 'Running', num: true }
  ]);
  tbody.id = 'tl-tools-body';

  const entries = tools.map((tool, index) => ({
    tool,
    index,
    row: makeToolRow(tool, totalCalls)
  }));
  entries.sort((a, b) => compareToolEntries(a, b, 'calls'));
  for (const entry of entries) tbody.appendChild(entry.row);

  select.addEventListener('change', () => {
    const mode = TOOL_SORTS.some((o) => o.value === select.value) ? select.value : 'calls';
    const sorted = entries.slice().sort((a, b) => compareToolEntries(a, b, mode));
    const frag = document.createDocumentFragment();
    for (const entry of sorted) frag.appendChild(entry.row);
    tbody.appendChild(frag);
    const option = TOOL_SORTS.find((o) => o.value === mode) || TOOL_SORTS[0];
    live.textContent = `Sorted by ${option.label.toLowerCase()}, highest first`;
  });

  const wrap = el('div', 'table-wrap tl-table-wrap');
  wrap.appendChild(table);
  if (!count) {
    wrap.hidden = true;
    const options = {
      icon: 'tools',
      title: 'No tool calls in this range',
      message: 'None of the assistant responses in this range invoked a tool. Widen the range or sync your LarpCode source to see tool usage.'
    };
    if (range !== 'all' && ctx && typeof ctx.setRange === 'function') {
      options.actionLabel = 'Show all time';
      options.onAction = () => ctx.setRange('all');
    }
    card.append(wrap, UI.emptyState(options));
  } else {
    card.appendChild(wrap);
  }
  section.appendChild(card);
  return section;
}

/* ------------------------------------------------------------------ */
/* 3. Categories + daily tool calls                                    */
/* ------------------------------------------------------------------ */

function buildCategoriesCard(categories, totalCalls, rangeLabel) {
  const card = el('section', 'card tl-card tl-chart-card tl-chart tl-categories');
  card.setAttribute('aria-labelledby', 'tl-categories-title');
  const count = categories.length;
  const { head } = makeCardHead(
    'Categories',
    'tl-categories-title',
    count
      ? `${UI.fmtInt(count)} ${plural(count, 'category', 'categories')} · ${rangeLabel}`
      : `Tool calls grouped by category · ${rangeLabel}`
  );
  card.appendChild(head);

  if (!count) {
    card.appendChild(el('p', 'tl-muted tl-muted-note', 'No tool calls in this range.'));
    return card;
  }

  const list = el('div', 'tl-cats');
  for (const entry of categories) {
    const meta = categoryMeta(entry.category);
    const calls = num(entry.calls);
    const share = numOrNull(entry.share) ?? (totalCalls > 0 ? calls / totalCalls : 0);
    const pctText = UI.fmtPct(clampPct(share * 100), 1);

    const row = el('div', 'tl-cat');
    row.title = `${meta.label}: ${UI.fmtInt(calls)} ${plural(calls, 'call', 'calls')} (${pctText} of tool calls)`;

    const main = el('div', 'tl-cat__main');
    const icon = el('span', 'tl-cat-tile');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = UI.icon(meta.icon, 13);
    main.append(icon, el('span', 'tl-cat__name', meta.label));

    const fig = el('div', 'tl-cat__fig');
    fig.append(
      el('span', 'tl-cat__count num', UI.fmtInt(calls)),
      el('span', 'tl-cat__pct', pctText)
    );

    row.append(main, fig, makeShareBar(share, {
      label: `${meta.label}: ${pctText} of tool calls`,
      extra: 'tl-cat__bar'
    }));
    list.appendChild(row);
  }
  card.appendChild(list);
  return card;
}

function buildDailyCard(dailyCalls, rangeLabel) {
  const card = el('section', 'card tl-card tl-chart-card tl-chart tl-daily');
  card.setAttribute('aria-labelledby', 'tl-daily-title');
  const { head, sub } = makeCardHead(
    'Daily tool calls',
    'tl-daily-title',
    `Tool calls per day · ${rangeLabel}`
  );
  card.appendChild(head);

  const items = [];
  let totalDayCalls = 0;
  let totalDayErrors = 0;
  for (let i = 0; i < dailyCalls.length; i++) {
    const entry = dailyCalls[i];
    const date = entry.date === null || entry.date === undefined ? '' : String(entry.date);
    const calls = num(entry.calls);
    const errors = num(entry.errors);
    totalDayCalls += calls;
    totalDayErrors += errors;
    const label = date ? UI.fmtDateShort(date) : '—';
    const fullDate = date ? UI.formatDateKey(date, { weekday: true, year: true }) : 'Unknown day';
    items.push({
      key: date || String(i),
      label,
      value: calls,
      title: `${fullDate} · ${UI.fmtInt(calls)} ${plural(calls, 'tool call', 'tool calls')} · ${UI.fmtInt(errors)} ${plural(errors, 'tool error', 'tool errors')}`
    });
  }

  if (!items.length || totalDayCalls <= 0) {
    card.appendChild(el('p', 'tl-muted tl-muted-note', 'No tool calls recorded on any day in this range.'));
    return card;
  }

  sub.textContent = `${UI.fmtInt(totalDayCalls)} ${plural(totalDayCalls, 'call', 'calls')} · ${UI.fmtInt(totalDayErrors)} ${plural(totalDayErrors, 'tool error', 'tool errors')}`;
  const host = el('div', 'tl-chart-host');
  Charts.columnChart(host, {
    items,
    height: 164,
    formatValue: (v) => UI.fmtInt(v),
    ariaLabel: `Daily tool calls, ${rangeLabel}`
  });
  card.appendChild(host);
  return card;
}

/* ------------------------------------------------------------------ */
/* 4. Agent plates                                                     */
/* ------------------------------------------------------------------ */

function agentFact(label, value, title = '', alert = false) {
  const fact = el('div', 'tl-fact');
  fact.appendChild(el('dt', 'tl-fact__label', label));
  const dd = el('dd', `tl-fact__value num${alert ? ' tl-fact__value--alert' : ''}`, value);
  if (title) dd.title = title;
  fact.appendChild(dd);
  return fact;
}

function buildAgentsSection(agents) {
  const section = el('section', 'tl-agents tl-agents-card');
  section.setAttribute('aria-labelledby', 'tl-agents-title');
  const count = agents.length;

  const head = el('header', 'tl-section-head');
  const main = el('div', 'tl-section-head__main');
  const title = el('h2', 'tl-section-title', 'Agents');
  title.id = 'tl-agents-title';
  const sub = el('p', 'tl-section-sub', count
    ? `${UI.fmtInt(count)} ${plural(count, 'agent', 'agents')} · sorted by tokens`
    : 'Responses grouped by agent');
  main.append(title, sub);
  head.appendChild(main);
  section.appendChild(head);

  if (!count) {
    section.appendChild(el('p', 'tl-muted tl-muted-note', 'No agent activity in this range.'));
    return section;
  }

  const grid = el('div', 'tl-agents__grid tl-agents-table');
  agents.forEach((agent, index) => {
    const name = String(agent.agent ?? 'unknown');
    const total = numOrNull(agent.total) ?? numOrNull(agent.tokens && agent.tokens.total) ?? 0;
    const share = numOrNull(agent.share) ?? 0;
    const records = numOrNull(agent.records);
    const sessions = numOrNull(agent.sessions);
    const errors = numOrNull(agent.errors);
    const toolsPer = numOrNull(agent.toolsPerRecord);
    const outputTps = numOrNull(agent.outputTps);

    const plate = el('article', 'card tl-card tl-agent');
    const plateHead = el('header', 'tl-agent__head');
    const nameEl = el('h3', 'mono tl-mono tl-agent__name', name);
    nameEl.title = name;
    const rank = el('span', 'chip tl-agent__chip', `#${index + 1}`);
    rank.title = `Ranked ${index + 1} by tokens in this range`;
    plateHead.append(nameEl, rank);
    plate.appendChild(plateHead);

    const metric = el('div', 'tl-metric tl-token tl-token-cell tl-agent__metric');
    const metricTop = el('div', 'tl-token-cell__top');
    metricTop.appendChild(el('span', 'tl-agent__metric-label', 'Tokens'));
    const figs = el('span', 'tl-agent__metric-figs');
    const tokenVal = el('span', 'tl-token-cell__val', UI.fmtTokens(total));
    tokenVal.title = `${UI.fmtTokensFull(total)} tokens`;
    figs.append(tokenVal, el('span', 'tl-token-cell__pct', shareText(share, 1)));
    metricTop.appendChild(figs);
    metric.append(
      metricTop,
      makeShareBar(share, { large: true, label: `${name}: ${shareText(share, 1)} of range tokens` })
    );
    plate.appendChild(metric);

    const errorCount = errors === null ? 0 : Math.max(0, Math.round(errors));
    const facts = el('dl', 'tl-agent__facts');
    facts.append(
      agentFact('Responses', records === null ? '—' : UI.fmtInt(records),
        records === null ? '' : `${UI.fmtInt(records)} ${plural(records, 'assistant response', 'assistant responses')}`),
      agentFact('Sessions', sessions === null ? '—' : UI.fmtInt(sessions),
        sessions === null ? '' : `${UI.fmtInt(sessions)} distinct ${plural(sessions, 'session', 'sessions')}`),
      agentFact('Avg duration', UI.fmtMs(agent.avgDurationMs)),
      agentFact('Avg TTFT', UI.fmtMs(agent.avgTtftMs)),
      agentFact('Output tok/s', fmtRate(outputTps), outputTps === null ? '' : `${fmtRate(outputTps)} output tokens per second`),
      agentFact('Tools per response', fixed(toolsPer, 2), toolsPer === null ? '' : `${fixed(toolsPer, 2)} tool calls per response on average`),
      agentFact('Errors', errorCount > 0 ? UI.fmtInt(errorCount) : '—',
        errorCount > 0 ? `${UI.fmtInt(errorCount)} ${plural(errorCount, 'error response', 'error responses')}` : 'No error responses',
        errorCount > 0)
    );
    plate.appendChild(facts);
    grid.appendChild(plate);
  });
  section.appendChild(grid);
  return section;
}

/* ------------------------------------------------------------------ */
/* 5. Main vs subagent plate                                           */
/* ------------------------------------------------------------------ */

function superOrder(key) {
  if (key === 'main') return 0;
  if (key === 'subagent') return 1;
  return 2;
}

function buildSuperCard(superagents) {
  const card = el('section', 'card tl-card tl-super-card');
  card.setAttribute('aria-labelledby', 'tl-super-title');
  const { head } = makeCardHead(
    'Main vs subagent',
    'tl-super-title',
    'How tokens and responses split across root sessions and spawned subagents'
  );
  card.appendChild(head);

  const rows = superagents
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => (superOrder(a.entry.key) - superOrder(b.entry.key)) || (a.index - b.index))
    .map((wrapped) => wrapped.entry);

  if (!rows.length) {
    card.appendChild(el('p', 'tl-muted tl-muted-note', 'No main or subagent responses in this range.'));
    return card;
  }

  const list = el('div', 'tl-super');
  for (const item of rows) {
    const key = String(item.key ?? '');
    const label = key === 'main' ? 'Main' : key === 'subagent' ? 'Subagent' : (key || 'Unknown');
    const share = numOrNull(item.share) ?? 0;
    const total = numOrNull(item.total) ?? 0;
    const records = numOrNull(item.records);
    const sessions = numOrNull(item.sessions);

    const row = el('div', 'tl-super__row');
    const rowHead = el('div', 'tl-super__head');
    rowHead.append(
      el('span', 'tl-super__name', label),
      el('span', 'tl-super__share', `${shareText(share, 1)} of tokens`)
    );
    row.appendChild(rowHead);
    row.appendChild(makeShareBar(share, {
      large: true,
      label: `${label}: ${shareText(share, 1)} of tokens in range`
    }));

    const facts = el('dl', 'tl-super__facts');
    facts.append(
      agentFact('Total tokens', UI.fmtTokens(total), `${UI.fmtTokensFull(total)} tokens`),
      agentFact('Responses', records === null ? '—' : UI.fmtInt(records),
        records === null ? '' : `${UI.fmtInt(records)} ${plural(records, 'assistant response', 'assistant responses')}`),
      agentFact('Sessions', sessions === null ? '—' : UI.fmtInt(sessions),
        sessions === null ? '' : `${UI.fmtInt(sessions)} distinct ${plural(sessions, 'session', 'sessions')}`),
      agentFact('Avg duration', UI.fmtMs(item.avgDurationMs)),
      agentFact('Output tok/s', fmtRate(item.outputTps)),
      agentFact('Tools per response', fixed(item.toolsPerRecord, 2))
    );
    row.appendChild(facts);
    list.appendChild(row);
  }

  card.appendChild(list);
  card.appendChild(el(
    'p',
    'tl-super__note',
    'Main = root-session responses; Subagent = responses in child sessions spawned by `subagent`/`task` tools.'
  ));
  return card;
}

/* ------------------------------------------------------------------ */
/* 6. Skills + MCP ledger cards                                        */
/* ------------------------------------------------------------------ */

function buildListCard({ id, title, unitOne, unitMany, nameHeading, rows, emptyMessage, rangeLabel, extraClass }) {
  const card = el('section', `card tl-card tl-mini-card tl-mini${extraClass ? ` ${extraClass}` : ''}`);
  card.setAttribute('aria-labelledby', id);
  const count = rows.length;
  const { head } = makeCardHead(
    title,
    id,
    count
      ? `${UI.fmtInt(count)} ${plural(count, unitOne, unitMany)} · ${rangeLabel}`
      : rangeLabel
  );
  card.appendChild(head);

  if (!count) {
    card.appendChild(el('p', 'tl-muted tl-muted-note', emptyMessage));
    return card;
  }

  const { table, tbody } = makeTable('tl-mini-table', [
    { label: nameHeading },
    { label: 'Calls', num: true },
    { label: 'Tokens', num: true },
    { label: 'Responses', num: true }
  ]);

  for (const item of rows) {
    const name = String(item.name ?? 'unknown');
    const calls = numOrNull(item.calls);
    const tokens = numOrNull(item.tokens);
    const records = numOrNull(item.records);

    const row = document.createElement('tr');
    const nameTd = document.createElement('td');
    const nameEl = el('span', 'mono tl-mono tl-mono-name', name);
    nameEl.title = name;
    nameTd.appendChild(nameEl);
    row.appendChild(nameTd);

    row.appendChild(numericCell(
      calls,
      calls === null ? '' : `${UI.fmtInt(calls)} ${plural(calls, 'call', 'calls')}`
    ));

    const tokensTd = el('td', 'num');
    if (tokens === null) {
      const dash = el('span', 'tl-none', '—');
      dash.title = 'Not available';
      tokensTd.appendChild(dash);
    } else {
      tokensTd.textContent = UI.fmtTokens(tokens);
      tokensTd.title = `${UI.fmtTokensFull(tokens)} tokens`;
    }
    row.appendChild(tokensTd);

    row.appendChild(numericCell(
      records,
      records === null ? '' : `${UI.fmtInt(records)} ${plural(records, 'response', 'responses')} invoked this tool`
    ));
    tbody.appendChild(row);
  }

  const wrap = el('div', 'table-wrap tl-table-wrap');
  wrap.appendChild(table);
  card.appendChild(wrap);
  return card;
}

/* ------------------------------------------------------------------ */
/* Root + page render                                                  */
/* ------------------------------------------------------------------ */

function buildRoot(data, ctx, range) {
  const root = el('div', 'page-stack tl-page');
  root.dataset.page = 'tools';

  const status = typeof ctx.getStatus === 'function' ? ctx.getStatus() : null;
  if (status && status.source && status.source.readable === false && status.source.syncing !== true) {
    root.appendChild(buildOfflineBanner(ctx));
  }

  const rangeLabel = RANGE_LABELS[range] || 'Selected range';
  const totals = data.totals && typeof data.totals === 'object' ? data.totals : {};
  const tools = asArray(data.tools).filter((item) => item && typeof item === 'object');
  const categories = asArray(data.categories).filter((item) => item && typeof item === 'object');
  const agents = asArray(data.agents).filter((item) => item && typeof item === 'object');
  const superagents = asArray(data.superagents).filter((item) => item && typeof item === 'object');
  const skills = asArray(data.skills).filter((item) => item && typeof item === 'object');
  const mcp = asArray(data.mcp).filter((item) => item && typeof item === 'object');
  const dailyCalls = asArray(data.dailyCalls).filter((item) => item && typeof item === 'object');

  const totalCalls = numOrNull(totals.toolCalls)
    ?? tools.reduce((sum, t) => sum + Math.max(0, num(t.calls)), 0);

  const stats = buildStats(data, rangeLabel);
  if (stats) root.appendChild(stats);

  root.appendChild(buildToolsSection(tools, totalCalls, range, rangeLabel, ctx));

  const chartsGrid = el('div', 'tl-grid');
  chartsGrid.append(
    buildCategoriesCard(categories, totalCalls, rangeLabel),
    buildDailyCard(dailyCalls, rangeLabel)
  );
  root.appendChild(chartsGrid);

  root.appendChild(buildAgentsSection(agents));
  root.appendChild(buildSuperCard(superagents));

  const listsGrid = el('div', 'tl-grid');
  listsGrid.append(
    buildListCard({
      id: 'tl-skills-title',
      title: 'Skills invoked',
      unitOne: 'skill',
      unitMany: 'skills',
      nameHeading: 'Skill',
      rows: skills,
      emptyMessage: 'No skill tool calls in this range',
      rangeLabel,
      extraClass: 'tl-skills'
    }),
    buildListCard({
      id: 'tl-mcp-title',
      title: 'MCP tools',
      unitOne: 'MCP tool',
      unitMany: 'MCP tools',
      nameHeading: 'MCP tool',
      rows: mcp,
      emptyMessage: 'No MCP tool calls in this range',
      rangeLabel,
      extraClass: 'tl-mcp'
    })
  );
  root.appendChild(listsGrid);

  return root;
}

export async function render(container, ctx) {
  ctx.setActions(UI.rangeSegment(ctx));
  const range = typeof ctx.getRange === 'function' ? ctx.getRange() : 'all';

  const loading = el('div', 'page-stack tl-page');
  loading.dataset.page = 'tools';
  loading.appendChild(UI.skeleton('dashboard'));
  container.replaceChildren(loading);

  let data;
  try {
    data = await ctx.api(`/api/tools?range=${encodeURIComponent(range)}`, { signal: ctx.signal });
  } catch (err) {
    if (!ctx.isCurrent() || (err && err.name === 'AbortError')) return;
    throw err;
  }
  if (!ctx.isCurrent()) return;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Tools response was empty.');
  }

  container.replaceChildren(buildRoot(data, ctx, range));
}

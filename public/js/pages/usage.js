import * as UI from '../core.js';
import * as Charts from '../charts.js';

const PERIOD_TITLES = {
  '24h': 'Last 24 hours',
  '7d': 'Last 7 days',
  all: 'All time'
};

const TONE_CYCLE = ['clay', 'clay-mid', 'clay-light', 'clay-deep', 'indigo-soft', 'neutral'];
const CATEGORY_TONES = {
  subagent: 'clay',
  skill: 'clay-mid',
  mcp: 'clay-light',
  other: 'clay-deep'
};

const LIMIT_DEFS = [
  { key: 'session', label: 'Current session' },
  { key: 'week', label: 'Current week' },
  { key: 'day', label: 'Today' }
];

const WINDOWS_PREVIEW = 10;
const WEEKS_PREVIEW = 12;
const ATTR_LIMIT = 8;

/* ------------------------------------------------------------------ */
/* Small shared helpers                                                */
/* ------------------------------------------------------------------ */

function numOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function plural(n, one) {
  return UI.pluralize(Number(n) || 0, one);
}

function shortModel(id) {
  const s = String(id ?? '');
  const cut = s.lastIndexOf('/');
  return cut >= 0 ? (s.slice(cut + 1) || s) : s;
}

function shareText(share) {
  const s = numOrNull(share);
  return s === null ? '—' : UI.fmtPct(s * 100, 1);
}

function shareOf(value, total) {
  const v = numOrNull(value) ?? 0;
  const t = numOrNull(total) ?? 0;
  return t > 0 ? v / t : null;
}

function elapsedPctOf(row, now) {
  const started = numOrNull(row && row.startedAt);
  const resets = numOrNull(row && row.resetsAt);
  const nowMs = numOrNull(now);
  if (started === null || resets === null || nowMs === null || resets <= started) return null;
  return Math.max(0, Math.min(100, ((nowMs - started) / (resets - started)) * 100));
}

function sameLocalDay(a, b) {
  const da = new Date(a);
  const db = new Date(b);
  return !Number.isNaN(da.getTime()) && !Number.isNaN(db.getTime())
    && da.getFullYear() === db.getFullYear()
    && da.getMonth() === db.getMonth()
    && da.getDate() === db.getDate();
}

function formatWindowRange(start, end) {
  const s = numOrNull(start);
  const e = numOrNull(end);
  if (s === null || e === null) return '—';
  if (sameLocalDay(s, e)) {
    return `${UI.fmtDateShort(s)} · ${UI.fmtTime(s)} – ${UI.fmtTime(e)}`;
  }
  return `${UI.fmtDateShort(s)} · ${UI.fmtTime(s)} – ${UI.fmtDateShort(e)} · ${UI.fmtTime(e)}`;
}

function formatWindowRangeExact(start, end) {
  const s = numOrNull(start);
  const e = numOrNull(end);
  if (s === null || e === null) return '—';
  return `${UI.fmtDateTime(s)} – ${UI.fmtDateTime(e)}`;
}

function periodTitleOf(period) {
  return PERIOD_TITLES[period] || PERIOD_TITLES['24h'];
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
/* Dark indigo limits slab                                             */
/* ------------------------------------------------------------------ */

function buildLimitColumn(def, row, now, index) {
  const r = row && typeof row === 'object' ? row : {};
  const budget = numOrNull(r.budget) ?? 0;
  const used = numOrNull(r.used) ?? 0;
  const active = r.active === true;
  const hasBudget = budget > 0;
  const pct = hasBudget ? numOrNull(r.pct) : null;
  const pctText = hasBudget ? `${Math.round(pct === null ? 0 : pct)}%` : 'No limit';
  const fillPct = hasBudget && pct !== null ? Math.max(0, Math.min(100, pct)) : 0;
  const elapsed = active && hasBudget ? elapsedPctOf(r, now) : null;
  const delta = numOrNull(r.paceDeltaPct);

  const detailText = hasBudget
    ? `${UI.fmtTokens(used)} of ${UI.fmtTokens(budget)} tokens`
    : `${UI.fmtTokens(used)} tokens used`;
  const detailTitle = hasBudget
    ? `${UI.fmtTokensFull(used)} of ${UI.fmtTokensFull(budget)} tokens`
    : `${UI.fmtTokensFull(used)} tokens used — no local limit set`;

  const pctTitle = hasBudget && pct !== null
    ? ` title="${UI.esc(`${UI.fmtPct(pct, 1)} of local budget used`)}"`
    : '';

  let barLabel;
  if (hasBudget) {
    barLabel = `${pctText} of local budget used`;
    if (elapsed !== null) barLabel += `; ${Math.round(elapsed)}% of the window elapsed`;
  } else {
    barLabel = 'No local limit set';
  }
  const tickHtml = elapsed !== null
    ? `<span class="us-bar__tick" style="left:${elapsed.toFixed(2)}%" aria-hidden="true"></span>`
    : '';

  let resetHtml;
  const resetsAt = numOrNull(r.resetsAt);
  if (active && resetsAt !== null) {
    resetHtml = `<p class="us-limit__reset" title="${UI.esc(`Resets ${UI.fmtDateTime(resetsAt)}`)}">Resets in ${UI.esc(UI.fmtCountdown(resetsAt - now))}</p>`;
  } else {
    resetHtml = '<p class="us-limit__reset">Window ended</p>';
  }

  let burnHtml = '';
  const burn = numOrNull(r.burnPerHour);
  const projected = numOrNull(r.projected);
  if (active && burn !== null && projected !== null) {
    const burnTitle = `${UI.fmtTokensFull(Math.round(burn))} tokens per hour burn · projected ${UI.fmtTokensFull(Math.round(projected))} tokens by window end`;
    burnHtml = `<p class="us-limit__burn" title="${UI.esc(burnTitle)}">${UI.esc(`${UI.fmtTokens(burn)} tok/hr burn · projected ${UI.fmtTokens(projected)}`)}</p>`;
  }

  let chipTone = 'muted';
  let chipText = 'Window ended';
  let paceHtml = '';
  if (!active) {
    paceHtml = '<span class="us-limit__pace us-limit__pace--muted">No active window</span>';
  } else if (!hasBudget) {
    chipTone = 'muted';
    chipText = 'Uncapped';
    paceHtml = '<span class="us-limit__pace us-limit__pace--muted">No limit set</span>';
  } else if (pct !== null && pct >= 100) {
    chipTone = 'danger';
    chipText = 'Limit reached';
  } else if (delta !== null) {
    if (Math.abs(delta) < 0.5) {
      chipTone = 'even';
      chipText = 'On pace';
      paceHtml = '<span class="us-limit__pace us-limit__pace--even">On pace</span>';
    } else if (delta > 0) {
      chipTone = 'warn';
      chipText = 'Ahead of pace';
      paceHtml = `<span class="us-limit__pace us-limit__pace--warn">+${Math.round(delta)}% ahead of pace</span>`;
    } else {
      chipTone = 'good';
      chipText = 'Behind pace';
      paceHtml = `<span class="us-limit__pace us-limit__pace--good">−${Math.abs(Math.round(delta))}% behind pace</span>`;
    }
  } else {
    chipTone = 'even';
    chipText = 'Tracking';
  }

  let warnHtml = '';
  const exhaustsAt = numOrNull(r.exhaustsAt);
  if (exhaustsAt !== null) {
    warnHtml = `<p class="us-limit__warn" title="${UI.esc(`Projected to reach the local limit at ${UI.fmtDateTime(exhaustsAt)}`)}">${UI.icon('alert', 14)}<span>At this pace the limit is reached in ${UI.esc(UI.fmtCountdown(exhaustsAt - now))}</span></p>`;
  }

  return `
    <div class="us-limit" data-window="${UI.esc(def.key)}">
      <div class="us-limit__head">
        <span class="us-limit__label">${UI.esc(def.label)}</span>
        <span class="us-limit__status us-limit__status--${chipTone}">${UI.esc(chipText)}</span>
      </div>
      <span class="us-limit__pct${hasBudget ? '' : ' us-limit__pct--none'}"${pctTitle}>${UI.esc(pctText)}</span>
      <div class="us-bar" role="img" aria-label="${UI.esc(barLabel)}">
        <span class="us-bar__fill" style="width:${fillPct.toFixed(2)}%;--i:${index}"></span>${tickHtml}
      </div>
      <p class="us-limit__tokens" title="${UI.esc(detailTitle)}">${UI.esc(detailText)}</p>
      ${burnHtml}
      <div class="us-limit__meta">
        ${resetHtml}
        ${paceHtml}
      </div>
      ${warnHtml}
    </div>`;
}

function buildLimits(limits, now, ctx) {
  const panel = document.createElement('section');
  panel.className = 'dark-panel us-limits';
  panel.setAttribute('aria-label', 'Local watch limits');

  const safeLimits = limits && typeof limits === 'object' ? limits : {};
  const columns = LIMIT_DEFS
    .map((def, i) => buildLimitColumn(def, safeLimits[def.key], now, i))
    .join('');

  panel.innerHTML = `
    <div class="us-limits__head">
      <div class="us-limits__heading">
        <h2 class="us-limits__title">Local watch limits</h2>
        <p class="us-limits__intro">Session, week and day budgets metered against this machine’s local ledger — ceilings are yours to set.</p>
      </div>
      <p class="us-limits__prompt mono">larpcode <span aria-hidden="true">›</span> /usage</p>
    </div>
    <div class="us-limits__grid">${columns}</div>
    <div class="us-limits__foot">
      <p class="us-limits__note">Local watch limits are yours to set — LarpCode exposes no plan ceiling locally. 0 = no limit.</p>
      <div class="us-limits__foot-meta">
        <span class="us-limits__updated" title="${UI.esc(UI.fmtDateTime(now))}">Updated ${UI.esc(UI.fmtRelative(now))}</span>
        <button type="button" class="us-limits__adjust">Adjust limits</button>
      </div>
    </div>`;

  const adjust = panel.querySelector('.us-limits__adjust');
  if (adjust) adjust.addEventListener('click', () => ctx.navigate('settings'));
  return panel;
}

/* ------------------------------------------------------------------ */
/* Period toolbar + summary ledger strip                               */
/* ------------------------------------------------------------------ */

function buildPeriodHead(period, segEl) {
  const head = document.createElement('div');
  head.className = 'us-period__head';

  const heading = document.createElement('div');
  heading.className = 'us-period__heading';
  const title = document.createElement('h2');
  title.className = 'us-period__title';
  title.textContent = 'Period summary';
  const label = document.createElement('span');
  label.className = 'us-period__label';
  label.textContent = periodTitleOf(period);
  heading.append(title, label);

  const range = document.createElement('div');
  range.className = 'us-period__range';
  if (segEl) range.appendChild(segEl);

  head.append(heading, range);
  return head;
}

function statTile({ label, value, meta, title, text = false }) {
  const valueCls = `stat__value us-stat__value${text ? ' us-stat__value--text' : ''}`;
  const titleAttr = title ? ` title="${UI.esc(title)}"` : '';
  const metaHtml = meta ? `<span class="stat__meta">${UI.esc(meta)}</span>` : '';
  return `
    <div class="stat us-stat">
      <span class="stat__label">${UI.esc(label)}</span>
      <span class="${valueCls}"${titleAttr}>${UI.esc(value)}</span>
      ${metaHtml}
    </div>`;
}

function buildSummary(data, period, segEl) {
  const wrap = document.createElement('section');
  wrap.className = 'us-period';
  wrap.setAttribute('aria-label', 'Period summary');

  const periodTitle = periodTitleOf(period);
  const totalTokens = numOrNull(data.totalTokens) ?? 0;
  const recordedCost = numOrNull(data.recordedCost);
  const attr = data.attribution && typeof data.attribution === 'object' ? data.attribution : {};
  const tiles = [];

  tiles.push(statTile({
    label: 'Total tokens',
    value: UI.fmtTokens(totalTokens),
    meta: periodTitle,
    title: `${UI.fmtTokensFull(totalTokens)} tokens in ${periodTitle.toLowerCase()}`
  }));

  if (recordedCost !== null) {
    tiles.push(statTile({
      label: 'Recorded cost',
      value: UI.fmtCost(recordedCost),
      meta: 'reported by LarpCode',
      title: `${UI.fmtCost(recordedCost)} recorded cost in ${periodTitle.toLowerCase()}`
    }));
  }

  const categories = asArray(attr.categories);
  if (totalTokens > 0 && categories.length) {
    let top = null;
    let topTokens = -1;
    for (const c of categories) {
      const tk = numOrNull(c && c.tokens) ?? 0;
      if (tk > topTokens) {
        top = c;
        topTokens = tk;
      }
    }
    if (top) {
      const label = String(top.label || top.key || 'Unknown category');
      const recs = Number(top.records) || 0;
      const sh = numOrNull(top.share) ?? shareOf(topTokens, totalTokens);
      tiles.push(statTile({
        label: 'Top driver',
        value: label,
        text: true,
        meta: `${shareText(sh)} share · ${UI.fmtInt(recs)} ${plural(recs, 'response')}`,
        title: `${label} · ${UI.fmtTokensFull(topTokens)} tokens (${shareText(sh)} of period tokens) across ${UI.fmtInt(recs)} ${plural(recs, 'response')}`
      }));
    }
  }

  const topTools = asArray(attr.topTools);
  if (topTools.length && topTools[0] && topTools[0].name) {
    const t = topTools[0];
    const calls = Number(t.calls) || 0;
    const recs = Number(t.records) || 0;
    const tTokens = numOrNull(t.tokens) ?? 0;
    const name = String(t.name);
    tiles.push(statTile({
      label: 'Top tool',
      value: name,
      text: true,
      meta: `${UI.fmtInt(calls)} ${plural(calls, 'call')} · ${UI.fmtInt(recs)} ${plural(recs, 'response')}`,
      title: `${name} · ${UI.fmtTokensFull(tTokens)} tokens (${shareText(t.share)} of period tokens) across ${UI.fmtInt(recs)} ${plural(recs, 'response')}`
    }));
  }

  const models = asArray(attr.models);
  if (models.length && models[0] && models[0].id) {
    const m = models[0];
    const id = String(m.id);
    const recs = Number(m.records) || 0;
    const mTokens = numOrNull(m.tokens) ?? 0;
    tiles.push(statTile({
      label: 'Top model',
      value: shortModel(id),
      text: true,
      meta: `${shareText(m.share)} share · ${UI.fmtInt(recs)} ${plural(recs, 'response')}`,
      title: `${id} · ${UI.fmtTokensFull(mTokens)} tokens (${shareText(m.share)} of period tokens) across ${UI.fmtInt(recs)} ${plural(recs, 'response')}`
    }));
  }

  wrap.appendChild(buildPeriodHead(period, segEl));
  const strip = document.createElement('div');
  strip.className = 'stat-row us-stats';
  strip.innerHTML = tiles.join('');
  wrap.appendChild(strip);
  return wrap;
}

/* ------------------------------------------------------------------ */
/* Where tokens went + attribution plates                              */
/* ------------------------------------------------------------------ */

function barCard({ className = '', title, meta = '', items, emptyMessage, note = '' }) {
  const card = document.createElement('section');
  card.className = `card us-card ${className}`.trim();

  const head = document.createElement('div');
  head.className = 'card__head';
  const h = document.createElement('h2');
  h.className = 'card__title';
  h.textContent = title;
  head.appendChild(h);
  if (meta) {
    const m = document.createElement('span');
    m.className = 'us-card__meta';
    m.textContent = meta;
    head.appendChild(m);
  }
  card.appendChild(head);

  const host = document.createElement('div');
  host.className = 'us-card__rows';
  card.appendChild(host);
  Charts.barRows(host, {
    items,
    formatValue: (v) => UI.fmtTokens(v),
    emptyMessage: emptyMessage || 'No data in this period'
  });

  if (note) {
    const p = document.createElement('p');
    p.className = 'us-card__note';
    p.textContent = note;
    card.appendChild(p);
  }
  return card;
}

function buildWhereCard(attr, totalTokens) {
  const card = document.createElement('section');
  card.className = 'card us-card us-where';

  const head = document.createElement('div');
  head.className = 'card__head';
  const h = document.createElement('h2');
  h.className = 'card__title';
  h.textContent = 'Where tokens went';
  head.appendChild(h);
  const meta = document.createElement('span');
  meta.className = 'us-card__meta';
  meta.textContent = 'share of period tokens';
  head.appendChild(meta);
  card.appendChild(head);

  const categories = asArray(attr.categories);
  const items = categories.map((c, i) => {
    const key = String((c && c.key) || '');
    const label = String((c && (c.label || c.key)) || 'Unknown category');
    const value = numOrNull(c && c.tokens) ?? 0;
    const recs = Number(c && c.records) || 0;
    const sh = numOrNull(c && c.share) ?? shareOf(value, totalTokens);
    return {
      id: key || String(i),
      label,
      value,
      tone: CATEGORY_TONES[key] || TONE_CYCLE[i % TONE_CYCLE.length],
      meta: `${shareText(sh)} share · ${UI.fmtInt(recs)} ${plural(recs, 'response')}`,
      title: `${label} · ${UI.fmtTokensFull(value)} tokens (${shareText(sh)} of period tokens) across ${UI.fmtInt(recs)} ${plural(recs, 'response')}`
    };
  });

  const host = document.createElement('div');
  host.className = 'us-card__rows';
  card.appendChild(host);
  Charts.barRows(host, {
    items,
    formatValue: (v) => UI.fmtTokens(v),
    emptyMessage: 'No category attribution in this period'
  });

  const note = document.createElement('p');
  note.className = 'us-where__note';
  note.textContent = 'Categories can overlap: a subagent response that calls an MCP tool counts in both.';
  card.appendChild(note);
  return card;
}

function buildTopToolsCard(attr) {
  const tools = asArray(attr.topTools).slice(0, ATTR_LIMIT);
  const items = tools.map((t, i) => {
    const name = String((t && t.name) || 'unknown');
    const calls = Number(t && t.calls) || 0;
    const recs = Number(t && t.records) || 0;
    const value = numOrNull(t && t.tokens) ?? 0;
    const sh = numOrNull(t && t.share);
    return {
      id: name,
      label: name,
      value,
      tone: TONE_CYCLE[i % TONE_CYCLE.length],
      meta: `${UI.fmtInt(calls)} ${plural(calls, 'call')} · ${UI.fmtInt(recs)} ${plural(recs, 'response')}`,
      title: `${name} · ${UI.fmtTokensFull(value)} tokens (${shareText(sh)} of period tokens) · ${UI.fmtInt(calls)} ${plural(calls, 'call')} across ${UI.fmtInt(recs)} ${plural(recs, 'response')}`
    };
  });
  return barCard({
    className: 'us-tools',
    title: 'Top tools',
    meta: tools.length ? `${UI.fmtInt(tools.length)} ${plural(tools.length, 'tool')}` : '',
    items,
    emptyMessage: 'No tool calls in this period'
  });
}

function buildModelsCard(attr) {
  const all = asArray(attr.models);
  const shown = all.slice(0, ATTR_LIMIT);
  const items = shown.map((m, i) => {
    const id = String((m && m.id) || 'unknown');
    const value = numOrNull(m && m.tokens) ?? 0;
    const recs = Number(m && m.records) || 0;
    const sh = numOrNull(m && m.share);
    return {
      id,
      label: shortModel(id) || 'unknown',
      value,
      tone: TONE_CYCLE[i % TONE_CYCLE.length],
      meta: `${shareText(sh)} · ${UI.fmtInt(recs)} resp.`,
      title: `${id} · ${UI.fmtTokensFull(value)} tokens (${shareText(sh)} of period tokens) across ${UI.fmtInt(recs)} responses`
    };
  });
  const extra = all.length - shown.length;
  return barCard({
    className: 'us-models',
    title: 'Models',
    meta: all.length ? `${UI.fmtInt(all.length)} ${plural(all.length, 'model')}` : '',
    items,
    emptyMessage: 'No model activity in this period',
    note: extra > 0 ? `+ ${UI.fmtInt(extra)} more ${plural(extra, 'model')} not shown` : ''
  });
}

function buildAgentsCard(attr) {
  const all = asArray(attr.agents);
  const shown = all.slice(0, ATTR_LIMIT);
  const items = shown.map((a, i) => {
    const agent = String((a && a.agent) || 'unknown');
    const value = numOrNull(a && a.tokens) ?? 0;
    const recs = Number(a && a.records) || 0;
    const sh = numOrNull(a && a.share);
    return {
      id: agent,
      label: agent,
      value,
      tone: TONE_CYCLE[(i + 1) % TONE_CYCLE.length],
      meta: `${shareText(sh)} · ${UI.fmtInt(recs)} resp.`,
      title: `${agent} · ${UI.fmtTokensFull(value)} tokens (${shareText(sh)} of period tokens) across ${UI.fmtInt(recs)} responses`
    };
  });
  const extra = all.length - shown.length;
  return barCard({
    className: 'us-agents',
    title: 'Agents',
    meta: all.length ? `${UI.fmtInt(all.length)} ${plural(all.length, 'agent')}` : '',
    items,
    emptyMessage: 'No agent activity in this period',
    note: extra > 0 ? `+ ${UI.fmtInt(extra)} more ${plural(extra, 'agent')} not shown` : ''
  });
}

function buildProjectsCard(attr) {
  const all = asArray(attr.projects);
  const shown = all.slice(0, ATTR_LIMIT);
  const items = shown.map((p, i) => {
    const label = String((p && (p.label || p.projectId)) || 'Unknown project');
    const projectId = String((p && p.projectId) || label);
    const value = numOrNull(p && p.tokens) ?? 0;
    const recs = Number(p && p.records) || 0;
    const sh = numOrNull(p && p.share);
    return {
      id: projectId,
      label,
      value,
      tone: TONE_CYCLE[i % TONE_CYCLE.length],
      meta: `${shareText(sh)} · ${UI.fmtInt(recs)} resp.`,
      title: `${label} · ${UI.fmtTokensFull(value)} tokens (${shareText(sh)} of period tokens) across ${UI.fmtInt(recs)} responses`
    };
  });
  const extra = all.length - shown.length;
  return barCard({
    className: 'us-projects',
    title: 'Projects',
    meta: all.length ? `${UI.fmtInt(all.length)} ${plural(all.length, 'project')}` : '',
    items,
    emptyMessage: 'No project activity in this period',
    note: extra > 0 ? `+ ${UI.fmtInt(extra)} more ${plural(extra, 'project')} not shown` : ''
  });
}

function buildAttribution(data) {
  const attr = data.attribution && typeof data.attribution === 'object' ? data.attribution : {};
  const totalTokens = numOrNull(data.totalTokens) ?? 0;
  const section = document.createElement('section');
  section.className = 'us-attr';
  section.setAttribute('aria-label', 'Where tokens went');
  section.appendChild(buildWhereCard(attr, totalTokens));
  section.appendChild(buildTopToolsCard(attr));
  section.appendChild(buildModelsCard(attr));
  section.appendChild(buildAgentsCard(attr));
  section.appendChild(buildProjectsCard(attr));
  return section;
}

/* ------------------------------------------------------------------ */
/* 5-hour windows + drawer                                             */
/* ------------------------------------------------------------------ */

function buildWindowDrawer(win, now) {
  const w = win && typeof win === 'object' ? win : {};
  const start = numOrNull(w.start) ?? 0;
  const end = numOrNull(w.end) ?? 0;
  const tokens = numOrNull(w.tokens) ?? 0;
  const requests = Number(w.requests) || 0;
  const sessions = Number(w.sessions) || 0;
  const rootSessions = Number(w.rootSessions) || 0;
  const active = w.active === true;

  const wrap = document.createElement('div');
  wrap.className = 'us-drawer';

  const statusHtml = active
    ? '<span class="badge badge--good">Active</span>'
    : `<span class="badge badge--neutral">Window ended</span><span class="us-drawer__when">${UI.esc(UI.fmtRelative(end, now))}</span>`;

  wrap.innerHTML = `
    <div class="us-drawer__top">${statusHtml}</div>
    <p class="us-drawer__range">${UI.esc(formatWindowRangeExact(start, end))}</p>
    <div class="us-drawer__tiles">
      <div class="us-drawer-tile">
        <span class="us-drawer-tile__label">Tokens</span>
        <span class="us-drawer-tile__value" title="${UI.esc(`${UI.fmtTokensFull(tokens)} tokens`)}">${UI.esc(UI.fmtTokens(tokens))}</span>
      </div>
      <div class="us-drawer-tile">
        <span class="us-drawer-tile__label">Requests</span>
        <span class="us-drawer-tile__value">${UI.esc(UI.fmtInt(requests))}</span>
      </div>
      <div class="us-drawer-tile">
        <span class="us-drawer-tile__label">Sessions</span>
        <span class="us-drawer-tile__value">${UI.esc(UI.fmtInt(sessions))}</span>
      </div>
      <div class="us-drawer-tile">
        <span class="us-drawer-tile__label">Root sessions</span>
        <span class="us-drawer-tile__value">${UI.esc(UI.fmtInt(rootSessions))}</span>
      </div>
    </div>
    <div class="us-drawer__sections"></div>`;

  const sections = wrap.querySelector('.us-drawer__sections');
  const models = asArray(w.models).filter((m) => m && typeof m === 'object');
  const agents = asArray(w.agents).filter((a) => a && typeof a === 'object');
  const modelSum = models.reduce((sum, m) => sum + (numOrNull(m.tokens) ?? 0), 0);
  const agentSum = agents.reduce((sum, a) => sum + (numOrNull(a.tokens) ?? 0), 0);

  if (models.length) {
    const section = document.createElement('section');
    section.className = 'us-drawer__section';
    const h = document.createElement('h3');
    h.className = 'eyebrow';
    h.textContent = 'Models';
    section.appendChild(h);
    const rows = document.createElement('div');
    rows.className = 'us-drawer__rows';
    section.appendChild(rows);
    const totalForShare = tokens > 0 ? tokens : modelSum;
    Charts.barRows(rows, {
      formatValue: (v) => UI.fmtTokens(v),
      emptyMessage: 'No model data for this window',
      items: models.map((m, i) => {
        const id = String(m.id || 'unknown');
        const value = numOrNull(m.tokens) ?? 0;
        const sh = shareOf(value, totalForShare);
        return {
          id,
          label: shortModel(id) || 'unknown',
          value,
          tone: TONE_CYCLE[i % TONE_CYCLE.length],
          meta: sh === null ? '—' : `${shareText(sh)} of window`,
          title: `${id} · ${UI.fmtTokensFull(value)} tokens in this window (${shareText(sh)} of window tokens)`
        };
      })
    });
    sections.appendChild(section);
  }

  if (agents.length) {
    const section = document.createElement('section');
    section.className = 'us-drawer__section';
    const h = document.createElement('h3');
    h.className = 'eyebrow';
    h.textContent = 'Agents';
    section.appendChild(h);
    const rows = document.createElement('div');
    rows.className = 'us-drawer__rows';
    section.appendChild(rows);
    const totalForShare = tokens > 0 ? tokens : agentSum;
    Charts.barRows(rows, {
      formatValue: (v) => UI.fmtTokens(v),
      emptyMessage: 'No agent data for this window',
      items: agents.map((a, i) => {
        const agent = String(a.agent || 'unknown');
        const value = numOrNull(a.tokens) ?? 0;
        const sh = shareOf(value, totalForShare);
        return {
          id: agent,
          label: agent,
          value,
          tone: TONE_CYCLE[(i + 1) % TONE_CYCLE.length],
          meta: sh === null ? '—' : `${shareText(sh)} of window`,
          title: `${agent} · ${UI.fmtTokensFull(value)} tokens in this window (${shareText(sh)} of window tokens)`
        };
      })
    });
    sections.appendChild(section);
  }

  return wrap;
}

function openWindowDrawer(ctx, win, now) {
  if (!ctx || typeof ctx.openDrawer !== 'function') return;
  ctx.openDrawer({
    kicker: '5-hour window',
    title: formatWindowRange(win && win.start, win && win.end),
    width: 440,
    content: buildWindowDrawer(win, now)
  });
}

function buildWindowsCard(windows, now, ctx) {
  const card = document.createElement('section');
  card.className = 'us-ledger us-windows';

  const list = asArray(windows)
    .filter((w) => w && typeof w === 'object')
    .slice()
    .sort((a, b) => (numOrNull(b.start) ?? 0) - (numOrNull(a.start) ?? 0));
  const count = list.length;

  const headHtml = `
    <div class="card__head">
      <h2 class="card__title">5-hour windows</h2>
      <span class="us-card__meta">${UI.esc(count ? `${UI.fmtInt(count)} ${plural(count, 'window')} · newest first` : 'chained session windows')}</span>
    </div>`;

  if (!count) {
    card.innerHTML = headHtml;
    card.appendChild(UI.emptyState({
      icon: 'clock',
      title: 'No 5-hour windows yet',
      message: 'Each chained 5-hour window appears here once assistant responses are recorded.'
    }));
    return card;
  }

  let maxTokens = 0;
  for (const w of list) {
    const t = numOrNull(w.tokens) ?? 0;
    if (t > maxTokens) maxTokens = t;
  }

  const rowsHtml = list.map((w, idx) => {
    const start = numOrNull(w.start) ?? 0;
    const end = numOrNull(w.end) ?? 0;
    const tokens = numOrNull(w.tokens) ?? 0;
    const requests = Number(w.requests) || 0;
    const sessions = Number(w.sessions) || 0;
    const rootSessions = Number(w.rootSessions) || 0;
    const active = w.active === true;
    const topModel = String(w.topModel || '');
    const rangeText = formatWindowRange(start, end);
    const exactRange = formatWindowRangeExact(start, end);
    const pct = maxTokens > 0 ? Math.max(0, Math.min(100, (tokens / maxTokens) * 100)) : 0;
    const extra = idx >= WINDOWS_PREVIEW;

    const statusHtml = active
      ? '<span class="badge badge--good">Active</span>'
      : `<span class="us-window-status" title="${UI.esc(`Ended ${UI.fmtDateTime(end)}`)}">${UI.esc(UI.fmtRelative(end, now))}</span>`;
    const rowLabel = `Open 5-hour window ${rangeText}: ${UI.fmtTokens(tokens)} tokens, ${UI.fmtInt(requests)} ${plural(requests, 'request')}`;

    return `
      <tr class="is-clickable us-window-row${extra ? ' us-window-row--extra' : ''}"${extra ? ' hidden' : ''}>
        <td>
          <span class="us-window-range" title="${UI.esc(exactRange)}">${UI.esc(rangeText)}</span>
        </td>
        <td>${statusHtml}</td>
        <td class="num">${UI.esc(UI.fmtInt(requests))}</td>
        <td class="num">
          <span class="us-cell-stack">
            <span>${UI.esc(UI.fmtInt(sessions))}</span>
            <span class="us-cell-sub">${UI.esc(UI.fmtInt(rootSessions))} root</span>
          </span>
        </td>
        <td>
          <span class="us-cell-model truncate" title="${UI.esc(topModel || 'No model data')}">${UI.esc(topModel ? shortModel(topModel) : '—')}</span>
        </td>
        <td class="num">
          <span class="us-share">
            <span class="us-share__num" title="${UI.esc(`${UI.fmtTokensFull(tokens)} tokens`)}">${UI.esc(UI.fmtTokens(tokens))}</span>
            <span class="us-share__bar" aria-hidden="true"><span class="us-share__fill" style="width:${pct.toFixed(2)}%"></span></span>
          </span>
        </td>
        <td class="us-col-open">
          <button type="button" class="us-rowopen" aria-haspopup="dialog" aria-label="${UI.esc(rowLabel)}" title="Open window details">${UI.icon('chevronRight', 16)}</button>
        </td>
      </tr>`;
  }).join('');

  card.innerHTML = `${headHtml}
    <div class="us-tableframe">
      <div class="table-wrap" role="region" aria-label="5-hour windows table" tabindex="0">
        <table class="table us-table" aria-label="5-hour windows, newest first">
          <thead>
            <tr>
              <th scope="col">Window</th>
              <th scope="col">Status</th>
              <th scope="col" class="num">Responses</th>
              <th scope="col" class="num">Sessions</th>
              <th scope="col">Top model</th>
              <th scope="col" class="num">Tokens</th>
              <th scope="col" class="us-col-open"><span class="sr-only">Details</span></th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </div>
    <div class="us-table-foot"></div>`;

  const tbody = card.querySelector('tbody');
  if (tbody) {
    const rows = tbody.querySelectorAll('tr.us-window-row');
    rows.forEach((tr, i) => {
      const w = list[i];
      const open = () => openWindowDrawer(ctx, w, now);
      tr.addEventListener('click', open);
    });
  }

  if (count > WINDOWS_PREVIEW) {
    const foot = card.querySelector('.us-table-foot');
    if (foot) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn--sm us-toggle';
      btn.setAttribute('aria-expanded', 'false');
      btn.textContent = `Show all ${UI.fmtInt(count)} windows`;
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('aria-expanded') !== 'true';
        btn.setAttribute('aria-expanded', String(next));
        btn.textContent = next ? 'Show fewer windows' : `Show all ${UI.fmtInt(count)} windows`;
        if (tbody) {
          tbody.querySelectorAll('tr.us-window-row--extra').forEach((row) => { row.hidden = !next; });
        }
      });
      foot.appendChild(btn);
    }
  }
  return card;
}

/* ------------------------------------------------------------------ */
/* Weekly buckets                                                      */
/* ------------------------------------------------------------------ */

function buildWeeksCard(weeks, now) {
  const card = document.createElement('section');
  card.className = 'us-ledger us-weeks';

  const list = asArray(weeks)
    .filter((w) => w && typeof w === 'object')
    .slice()
    .sort((a, b) => (numOrNull(a.start) ?? 0) - (numOrNull(b.start) ?? 0));
  const count = list.length;

  const headHtml = `
    <div class="card__head">
      <h2 class="card__title">Weekly buckets</h2>
      <span class="us-card__meta">${UI.esc(count ? `${UI.fmtInt(count)} ${plural(count, 'week')} · oldest to newest` : 'by local reset week')}</span>
    </div>`;

  if (!count) {
    card.innerHTML = `${headHtml}<p class="us-muted">No weekly buckets yet.</p>`;
    return card;
  }

  card.innerHTML = `${headHtml}
    <div class="us-weeks__chart"><p class="us-weeks__chart-cap">Tokens per week · oldest to newest</p></div>
    <div class="us-weeks__table"></div>
    <div class="us-table-foot"></div>`;

  const chartHost = card.querySelector('.us-weeks__chart');
  if (chartHost) {
    const items = list.map((w) => {
      const start = numOrNull(w.start) ?? 0;
      const end = numOrNull(w.end) ?? 0;
      const tokens = numOrNull(w.tokens) ?? 0;
      const requests = Number(w.requests) || 0;
      const sessions = Number(w.sessions) || 0;
      const topModel = String(w.topModel || '');
      const active = w.active === true;
      let title = `Week of ${UI.fmtDate(start)} · ${UI.fmtTokensFull(tokens)} tokens · ${UI.fmtInt(requests)} ${plural(requests, 'request')} · ${UI.fmtInt(sessions)} ${plural(sessions, 'session')}`;
      if (topModel) title += ` · top model ${shortModel(topModel)}`;
      if (active) title += ' · active week';
      return {
        key: String(start),
        label: UI.fmtDateShort(start),
        value: tokens,
        title
      };
    });
    Charts.columnChart(chartHost, {
      items,
      height: 160,
      formatValue: (v) => UI.fmtTokens(v),
      ariaLabel: 'Tokens by weekly bucket, oldest to newest'
    });
  }

  const extras = count > WEEKS_PREVIEW;
  const rowsHtml = list.map((w, idx) => {
    const start = numOrNull(w.start) ?? 0;
    const end = numOrNull(w.end) ?? 0;
    const tokens = numOrNull(w.tokens) ?? 0;
    const requests = Number(w.requests) || 0;
    const topModel = String(w.topModel || '');
    const active = w.active === true;
    const extra = extras && idx < count - WEEKS_PREVIEW;
    const statusHtml = active
      ? '<span class="badge badge--good">Active</span>'
      : `<span class="us-window-status" title="${UI.esc(`Ended ${UI.fmtDateTime(end)}`)}">${UI.esc(UI.fmtRelative(end, now))}</span>`;
    return `
      <tr class="us-week-row${extra ? ' us-week-row--extra' : ''}"${extra ? ' hidden' : ''}>
        <td>
          <span class="us-week-label" title="${UI.esc(`Week of ${UI.fmtDate(start)}`)}">${UI.esc(UI.fmtDateShort(start))}</span>
        </td>
        <td>${statusHtml}</td>
        <td class="num">${UI.esc(UI.fmtInt(requests))}</td>
        <td>
          <span class="us-cell-model truncate" title="${UI.esc(topModel || 'No model data')}">${UI.esc(topModel ? shortModel(topModel) : '—')}</span>
        </td>
        <td class="num">
          <span class="us-week-tokens" title="${UI.esc(`${UI.fmtTokensFull(tokens)} tokens`)}">${UI.esc(UI.fmtTokens(tokens))}</span>
        </td>
      </tr>`;
  }).join('');

  const tableHost = card.querySelector('.us-weeks__table');
  if (tableHost) {
    tableHost.innerHTML = `
      <div class="us-tableframe">
        <div class="table-wrap" role="region" aria-label="Weekly buckets table" tabindex="0">
          <table class="table us-table us-weeks-table" aria-label="Weekly buckets, oldest to newest">
            <thead>
              <tr>
                <th scope="col">Week</th>
                <th scope="col">Status</th>
                <th scope="col" class="num">Requests</th>
                <th scope="col">Top model</th>
                <th scope="col" class="num">Tokens</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>`;
  }

  if (extras) {
    const foot = card.querySelector('.us-table-foot');
    if (foot) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn--sm us-toggle';
      btn.setAttribute('aria-expanded', 'false');
      btn.textContent = `Show all ${UI.fmtInt(count)} weeks`;
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('aria-expanded') !== 'true';
        btn.setAttribute('aria-expanded', String(next));
        btn.textContent = next ? 'Show fewer weeks' : `Show all ${UI.fmtInt(count)} weeks`;
        if (tableHost) {
          tableHost.querySelectorAll('tr.us-week-row--extra').forEach((row) => { row.hidden = !next; });
        }
      });
      foot.appendChild(btn);
    }
  }

  return card;
}

/* ------------------------------------------------------------------ */
/* Insights — margin notes                                             */
/* ------------------------------------------------------------------ */

function buildInsightsCard(insights) {
  const card = document.createElement('section');
  card.className = 'us-insights-card';

  const mast = document.createElement('div');
  mast.className = 'us-insights__mast';
  const h = document.createElement('h2');
  h.className = 'us-insights__title';
  h.textContent = 'Insights';
  const aside = document.createElement('p');
  aside.className = 'us-insights__aside';
  aside.textContent = 'margin notes from the ledger';
  mast.append(h, aside);

  const ul = document.createElement('ul');
  ul.className = 'us-insights';
  card.append(mast, ul);

  let i = 0;
  for (const raw of insights) {
    i += 1;
    const ins = raw && typeof raw === 'object' ? raw : {};
    const tone = ins.tone === 'good' || ins.tone === 'warn' ? ins.tone : 'neutral';
    const li = document.createElement('li');
    li.className = `us-insight us-insight--${tone}`;
    const dot = document.createElement('span');
    dot.className = 'dot us-insight__dot';
    dot.setAttribute('aria-hidden', 'true');
    const body = document.createElement('div');
    body.className = 'us-insight__body';
    const title = document.createElement('span');
    title.className = 'us-insight__title';
    title.textContent = String(ins.title || '');
    const detail = document.createElement('span');
    detail.className = 'us-insight__detail';
    detail.textContent = String(ins.detail || '');
    body.append(title, detail);
    const folio = document.createElement('span');
    folio.className = 'us-insight__folio';
    folio.setAttribute('aria-hidden', 'true');
    folio.textContent = String(i).padStart(2, '0');
    li.append(dot, body, folio);
    ul.appendChild(li);
  }
  return card;
}

/* ------------------------------------------------------------------ */
/* Empty period / empty ledger                                         */
/* ------------------------------------------------------------------ */

function hasPeriodResponses(data) {
  const total = numOrNull(data.totalTokens) ?? 0;
  if (total > 0) return true;
  const attr = data.attribution && typeof data.attribution === 'object' ? data.attribution : {};
  const categories = asArray(attr.categories);
  if (categories.some((c) => (Number(c && c.records) || 0) > 0 || (numOrNull(c && c.tokens) ?? 0) > 0)) return true;
  const tools = asArray(attr.topTools);
  if (tools.some((t) => (Number(t && t.records) || 0) > 0 || (numOrNull(t && t.tokens) ?? 0) > 0)) return true;
  const lists = [attr.models, attr.agents, attr.projects];
  return lists.some((list) => asArray(list).some((x) => (numOrNull(x && x.tokens) ?? 0) > 0 || (Number(x && x.records) || 0) > 0));
}

function buildEmptyState(period, ctx) {
  let empty;
  if (period === 'all') {
    empty = UI.emptyState({
      icon: 'usage',
      title: 'No LarpCode usage recorded yet',
      message: 'Once LarpCode writes assistant responses to its local database, they will appear here after the next sync.',
      actionLabel: 'Open Settings',
      onAction: () => ctx.navigate('settings')
    });
  } else {
    const windowLabel = period === '7d' ? 'the last 7 days' : 'the last 24 hours';
    empty = UI.emptyState({
      icon: 'usage',
      title: 'No responses in this period',
      message: `Nothing was recorded in ${windowLabel}. Widen the period to see earlier usage, or check your data source in Settings.`,
      actionLabel: 'Show all time',
      onAction: () => ctx.updateParams({ period: null }, { replace: true })
    });
  }
  empty.classList.add('us-empty');
  return empty;
}

/* ------------------------------------------------------------------ */
/* Page render                                                         */
/* ------------------------------------------------------------------ */

export async function render(container, ctx) {
  const period = ['24h', '7d', 'all'].includes(ctx.params.period) ? ctx.params.period : '24h';

  const segEl = UI.segmented({
    options: [
      { value: '24h', label: 'Last 24 hours' },
      { value: '7d', label: '7 days' },
      { value: 'all', label: 'All time' }
    ],
    value: period,
    ariaLabel: 'Usage period',
    onChange: (v) => ctx.updateParams({ period: v === '24h' ? null : v }, { replace: true })
  });

  const loading = document.createElement('div');
  loading.className = 'page-stack';
  loading.dataset.page = 'usage';
  const loadingBar = document.createElement('section');
  loadingBar.className = 'us-period';
  loadingBar.setAttribute('aria-label', 'Period summary');
  loadingBar.appendChild(buildPeriodHead(period, segEl));
  loading.append(loadingBar, UI.skeleton('dashboard'));
  container.replaceChildren(loading);

  let data;
  try {
    data = await ctx.api(`/api/usage?period=${encodeURIComponent(period)}`, { signal: ctx.signal });
  } catch (err) {
    if (!ctx.isCurrent() || (err && err.name === 'AbortError')) return;
    throw err;
  }
  if (!ctx.isCurrent()) return;
  if (!data || typeof data !== 'object') throw new Error('Usage response was empty.');

  const status = typeof ctx.getStatus === 'function' ? ctx.getStatus() : null;
  const now = numOrNull(data.now) ?? numOrNull(status && status.app && status.app.now) ?? Date.now();
  const limits = data.limits && typeof data.limits === 'object' ? data.limits : {};

  const root = document.createElement('div');
  root.className = 'page-stack';
  root.dataset.page = 'usage';

  if (status && status.source && status.source.readable === false && status.source.syncing !== true) {
    root.appendChild(buildOfflineBanner(ctx));
  }
  root.appendChild(buildSummary(data, period, segEl));
  root.appendChild(buildLimits(limits, now, ctx));

  if (!hasPeriodResponses(data)) {
    root.appendChild(buildEmptyState(period, ctx));
    container.replaceChildren(root);
    return;
  }

  root.appendChild(buildAttribution(data));
  root.appendChild(buildWindowsCard(data.windows, now, ctx));
  root.appendChild(buildWeeksCard(data.weeks, now));
  const insights = asArray(data.insights);
  if (insights.length) root.appendChild(buildInsightsCard(insights));

  container.replaceChildren(root);

  const frames = Array.from(root.querySelectorAll('.us-tableframe'));
  const prefix = 'us';
  let frameRaf = 0;
  const updateFrames = () => {
    frameRaf = 0;
    for (const frame of frames) {
      const wrap = frame.querySelector('.table-wrap');
      if (!wrap) continue;
      const maxScroll = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
      const scrollable = maxScroll > 1;
      frame.classList.toggle('is-scrollable', scrollable);
      frame.classList.toggle('is-at-start', !scrollable || wrap.scrollLeft <= 1);
      frame.classList.toggle('is-at-end', !scrollable || wrap.scrollLeft >= maxScroll - 1);
      frame.style.setProperty(`--${prefix}-edge-r`, `${Math.max(0, wrap.offsetWidth - wrap.clientWidth)}px`);
      frame.style.setProperty(`--${prefix}-edge-b`, `${Math.max(0, wrap.offsetHeight - wrap.clientHeight)}px`);
    }
  };
  const scheduleFrames = () => {
    if (frameRaf) return;
    frameRaf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(updateFrames) : 0;
    if (!frameRaf) updateFrames();
  };
  root.addEventListener('scroll', scheduleFrames, true);
  window.addEventListener('resize', scheduleFrames);
  updateFrames();
  scheduleFrames();
  if (typeof ctx.onCleanup === 'function') {
    ctx.onCleanup(() => {
      if (frameRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frameRaf);
      frameRaf = 0;
      root.removeEventListener('scroll', scheduleFrames, true);
      window.removeEventListener('resize', scheduleFrames);
    });
  }
}

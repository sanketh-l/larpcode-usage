import * as UI from '../core.js';
import * as Charts from '../charts.js';

const RANGE_LABELS = { all: 'All time', '30d': 'Last 30 days', '7d': 'Last 7 days', today: 'Today' };
const TONE_CYCLE = ['clay', 'clay-mid', 'clay-light', 'clay-deep', 'indigo-soft', 'neutral'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

function pad2(n) {
  return String(Math.trunc(Math.abs(Number(n) || 0))).padStart(2, '0');
}

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function safeTone(tone) {
  return tone === 'good' || tone === 'warn' ? tone : 'neutral';
}

function shortModel(id) {
  const s = String(id ?? '');
  const cut = s.lastIndexOf('/');
  return cut >= 0 ? (s.slice(cut + 1) || s) : s;
}

function hourLabel(hour) {
  const n = numOrNull(hour);
  return n === null ? '—' : `${pad2(n)}:00`;
}

function weekResetLabel(settings) {
  const dayRaw = numOrNull(settings && settings.weeklyResetDay);
  const hourRaw = numOrNull(settings && settings.weeklyResetHour);
  const day = dayRaw !== null && dayRaw >= 0 && dayRaw <= 6 ? Math.trunc(dayRaw) : 1;
  const hour = hourRaw !== null && hourRaw >= 0 && hourRaw <= 23 ? Math.trunc(hourRaw) : 0;
  return `Resets ${WEEKDAYS[day]} ${pad2(hour)}:00`;
}

function spanLabel(firstDate, lastDate) {
  if (!firstDate || !lastDate) return '';
  if (firstDate === lastDate) return UI.formatDateKey(firstDate, { year: true });
  const y1 = String(firstDate).slice(0, 4);
  const y2 = String(lastDate).slice(0, 4);
  if (y1 === y2) return `${UI.fmtDateShort(firstDate)} – ${UI.fmtDateShort(lastDate)}`;
  return `${UI.formatDateKey(firstDate, { year: true })} – ${UI.formatDateKey(lastDate, { year: true })}`;
}

function elapsedPctOf(row, now) {
  const started = numOrNull(row && row.startedAt);
  const resets = numOrNull(row && row.resetsAt);
  const nowMs = numOrNull(now);
  if (started === null || resets === null || nowMs === null || resets <= started) return null;
  return Math.max(0, Math.min(100, ((nowMs - started) / (resets - started)) * 100));
}

function responseCount(totals) {
  const t = totals || {};
  const raw = t.messages !== undefined && t.messages !== null ? t.messages : t.records;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function mixSummary(tokens) {
  const t = tokens || {};
  return `In ${UI.fmtTokens(Number(t.input) || 0)} · Out ${UI.fmtTokens(Number(t.output) || 0)} · Cache ${UI.fmtTokens(Number(t.cacheRead) || 0)}`;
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

/* ------------------------------------------------------------------ */
/* Usage slab (dark indigo instrument panel)                           */
/* ------------------------------------------------------------------ */

function windowData(key, label, sub, row, now) {
  const r = row || {};
  const budget = numOrNull(r.budget) ?? 0;
  const used = numOrNull(r.used) ?? 0;
  const active = r.active === true;
  const hasBudget = budget > 0;
  const pct = hasBudget ? numOrNull(r.pct) : null;
  const pctText = hasBudget ? `${Math.round(pct === null ? 0 : pct)}%` : 'No limit';
  const fillPct = hasBudget && pct !== null ? Math.max(0, Math.min(100, pct)) : 0;
  const elapsed = active && hasBudget ? elapsedPctOf(r, now) : null;

  const detailText = hasBudget
    ? `${UI.fmtTokens(used)} of ${UI.fmtTokens(budget)} tokens`
    : `${UI.fmtTokens(used)} tokens used`;
  const detailTitle = hasBudget
    ? `${UI.fmtTokensFull(used)} of ${UI.fmtTokensFull(budget)} tokens`
    : `${UI.fmtTokensFull(used)} tokens used — no local limit set`;

  let resetText;
  const resetsAt = numOrNull(r.resetsAt);
  if (active && resetsAt !== null && numOrNull(now) !== null) {
    resetText = `Resets in ${UI.fmtCountdown(resetsAt - now)}`;
  } else if (key === 'session') {
    resetText = 'No active session window';
  } else {
    resetText = 'Window ended';
  }

  let pace = null;
  if (active && hasBudget) {
    const delta = numOrNull(r.paceDeltaPct);
    if (delta !== null) {
      if (Math.abs(delta) < 0.5) pace = { tone: 'even', text: 'On pace' };
      else if (delta > 0) pace = { tone: 'warn', text: `+${Math.round(delta)}% ahead of pace` };
      else pace = { tone: 'good', text: `−${Math.abs(Math.round(delta))}% behind pace` };
    }
  }

  return { key, label, sub, hasBudget, pct, pctText, fillPct, elapsed, detailText, detailTitle, resetText, pace };
}

function paceChip(pace) {
  if (!pace) return '';
  return `<span class="ov-usage__pace ov-usage__pace--${pace.tone}">${UI.esc(pace.text)}</span>`;
}

function leadWindowHtml(d) {
  const hasPct = d.hasBudget && d.pct !== null;
  const pctTitle = hasPct ? ` title="${UI.esc(`${UI.fmtPct(d.pct, 1)} of local budget used`)}"` : '';
  const pctHtml = hasPct
    ? `<span class="ov-usage__pct"${pctTitle}>${UI.esc(String(Math.round(d.pct)))}<span class="ov-usage__pct-unit" aria-hidden="true">%</span></span>`
    : `<span class="ov-usage__pct ov-usage__pct--none">${UI.esc(d.pctText)}</span>`;
  const tickHtml = d.elapsed !== null
    ? `<span class="ov-usage__tick" style="left:${d.elapsed.toFixed(2)}%"></span>`
    : '';
  return `
      <div class="ov-usage__row ov-usage__row--lead" data-window="${UI.esc(d.key)}">
        <div class="ov-usage__lead">
          ${pctHtml}
          <span class="ov-usage__label">${UI.esc(d.label)}</span>
          <span class="ov-usage__sub">${UI.esc(d.sub)}</span>
        </div>
        <div class="ov-usage__bar" aria-hidden="true">
          <span class="ov-usage__fill" style="width:${d.fillPct.toFixed(2)}%"></span>${tickHtml}
        </div>
        <div class="ov-usage__detail" title="${UI.esc(d.detailTitle)}">${UI.esc(d.detailText)}</div>
      </div>`;
}

function compactWindowHtml(d) {
  const hasPct = d.hasBudget && d.pct !== null;
  const pctTitle = hasPct ? ` title="${UI.esc(`${UI.fmtPct(d.pct, 1)} of local budget used`)}"` : '';
  const pctHtml = `<span class="ov-usage__pct ov-usage__pct--sm${hasPct ? '' : ' ov-usage__pct--none'}"${pctTitle}>${UI.esc(d.pctText)}</span>`;
  const tickHtml = d.elapsed !== null
    ? `<span class="ov-usage__tick" style="left:${d.elapsed.toFixed(2)}%"></span>`
    : '';
  const paceHtml = d.pace ? `\n          ${paceChip(d.pace)}` : '';
  return `
      <div class="ov-usage__row" data-window="${UI.esc(d.key)}">
        <div class="ov-usage__head">
          <span class="ov-usage__names">
            <span class="ov-usage__label">${UI.esc(d.label)}</span>
            <span class="ov-usage__sub">${UI.esc(d.sub)}</span>
          </span>
          ${pctHtml}
        </div>
        <div class="ov-usage__bar ov-usage__bar--sm" aria-hidden="true">
          <span class="ov-usage__fill" style="width:${d.fillPct.toFixed(2)}%"></span>${tickHtml}
        </div>
        <div class="ov-usage__meta">
          <span class="ov-usage__detail" title="${UI.esc(d.detailTitle)}">${UI.esc(d.detailText)}</span>
          <span class="ov-usage__reset">${UI.esc(d.resetText)}</span>${paceHtml}
        </div>
      </div>`;
}

function buildUsageSlab(windows, ctx, now) {
  const slab = document.createElement('section');
  slab.className = 'dark-panel ov-usage';
  slab.setAttribute('aria-label', 'Local budgets');

  let settings = {};
  try {
    settings = (typeof ctx.getSettings === 'function' && ctx.getSettings()) || {};
  } catch { settings = {}; }
  const dailyBudget = numOrNull(settings && settings.budgets && settings.budgets.dailyTokens) ?? 0;

  const entries = [];
  if (windows && windows.session) entries.push(windowData('session', 'Current session', '5-hour window', windows.session, now));
  if (windows && windows.week) entries.push(windowData('week', 'Current week', weekResetLabel(settings), windows.week, now));
  if (dailyBudget > 0 && windows && windows.day) entries.push(windowData('day', 'Today', 'Daily', windows.day, now));

  let body;
  let foot = '';
  if (entries.length) {
    const lead = entries[0];
    const rest = entries.slice(1);
    body = `<div class="ov-usage__rows">${leadWindowHtml(lead)}${rest.length ? `\n        <div class="ov-usage__rest">${rest.map(compactWindowHtml).join('')}</div>` : ''}\n      </div>`;
    foot = `
      <div class="ov-usage__foot">
        <span class="ov-usage__foot-reset">${UI.esc(lead.resetText)}</span>
        ${paceChip(lead.pace)}
      </div>`;
  } else {
    body = `
      <div class="ov-usage__rows">
        <div class="ov-usage__row ov-usage__row--lead">
          <div class="ov-usage__lead">
            <span class="ov-usage__pct ov-usage__pct--none">—</span>
            <span class="ov-usage__label">Local budgets</span>
          </div>
        </div>
        <p class="ov-usage__unavailable">Usage windows are unavailable right now.</p>
      </div>`;
  }

  slab.innerHTML = `
      <div class="ov-usage__top">
        <span class="ov-usage__meta-label">Local budgets</span>
        <button type="button" class="link ov-usage__settings">Adjust in Settings <span aria-hidden="true">→</span></button>
      </div>
      ${body}${foot}
      <p class="ov-usage__note">Local watch limits — LarpCode exposes no plan ceiling.</p>`;

  const settingsBtn = slab.querySelector('.ov-usage__settings');
  if (settingsBtn) settingsBtn.addEventListener('click', () => ctx.navigate('settings'));
  return slab;
}

/* ------------------------------------------------------------------ */
/* Mini ledger cells (below the slab)                                  */
/* ------------------------------------------------------------------ */

function buildMiniCells(totals, activity, range) {
  const wrap = document.createElement('div');
  wrap.className = 'ov-mini';
  const cells = [];

  const activeDays = Number(totals.activeDays) || 0;
  let span;
  if (range === 'all') span = Number(activity && activity.spanDays) || 0;
  else if (range === '30d') span = 30;
  else if (range === '7d') span = 7;
  else span = 1;
  const activeTip = `${UI.fmtInt(activeDays)} active ${UI.pluralize(activeDays, 'day')} in ${(RANGE_LABELS[range] || 'this range').toLowerCase()}`;
  cells.push(`
      <div class="ov-mini__cell">
        <span class="ov-mini__label">Active days</span>
        <span class="ov-mini__value" title="${UI.esc(activeTip)}">${UI.esc(UI.fmtInt(activeDays))}</span>
        <span class="ov-mini__meta">of ${UI.esc(UI.fmtInt(span))}-day span</span>
      </div>`);

  const peak = totals.peakHour;
  if (peak && numOrNull(peak.hour) !== null) {
    const h = Number(peak.hour);
    const peakTokens = numOrNull(peak.tokens) ?? 0;
    const peakRecords = numOrNull(peak.records) ?? 0;
    const tip = `${hourLabel(Math.trunc(h))}–${hourLabel((Math.trunc(h) + 1) % 24)} · ${UI.fmtTokensFull(peakTokens)} tokens · ${UI.fmtInt(peakRecords)} ${UI.pluralize(peakRecords, 'response')}`;
    cells.push(`
      <div class="ov-mini__cell">
        <span class="ov-mini__label">Peak hour</span>
        <span class="ov-mini__value" title="${UI.esc(tip)}">${UI.esc(hourLabel(h))}</span>
        <span class="ov-mini__meta">${UI.esc(UI.fmtTokens(peakTokens))} tokens</span>
      </div>`);
  }

  wrap.innerHTML = cells.join('');
  return wrap;
}

/* ------------------------------------------------------------------ */
/* Hero: calendar plate + slab column                                  */
/* ------------------------------------------------------------------ */

function buildCalendarAside(activity) {
  const a = activity || {};
  const peak = a.peakDay || null;
  const busy = a.busiestWeekday || null;
  const peakDate = peak && peak.date ? String(peak.date) : '';
  const peakTotal = numOrNull(peak && peak.total);
  const busyDow = busy ? numOrNull(busy.weekday) : null;
  const busyRecords = busy ? numOrNull(busy.records) : null;
  const items = [];

  if (peakDate && peakTotal !== null) {
    items.push(`
      <div class="ov-cal__aside-item">
        <span class="ov-cal__aside-label">Peak day</span>
        <span class="ov-cal__aside-value">${UI.esc(UI.fmtDateShort(peakDate))}</span>
        <span class="ov-cal__aside-meta">${UI.esc(UI.fmtTokens(peakTotal))} tokens</span>
      </div>`);
  }
  if (busyDow !== null && busyDow >= 0 && busyDow <= 6) {
    const meta = busyRecords !== null && busyRecords > 0
      ? `${UI.fmtInt(busyRecords)} ${UI.pluralize(busyRecords, 'response')}`
      : 'busiest weekday in range';
    items.push(`
      <div class="ov-cal__aside-item">
        <span class="ov-cal__aside-label">Busiest weekday</span>
        <span class="ov-cal__aside-value">${UI.esc(WEEKDAYS[Math.trunc(busyDow)])}</span>
        <span class="ov-cal__aside-meta">${UI.esc(meta)}</span>
      </div>`);
  }
  if (!items.length) return null;
  const aside = document.createElement('div');
  aside.className = 'ov-cal__aside';
  aside.innerHTML = items.join('');
  return aside;
}

function buildHero(overview, activityAll, ctx, range, windows, now) {
  const hero = document.createElement('div');
  hero.className = 'ov-hero';

  const totals = overview.totals || {};
  const tokens = totals.tokens || {};
  const activity = overview.activity || {};
  const totalTokens = numOrNull(tokens.total) ?? 0;
  const messages = responseCount(totals);
  const rangeLabel = RANGE_LABELS[range] || 'All time';

  // --- Left: activity calendar plate ---
  const card = document.createElement('section');
  card.className = 'card ov-calendar';
  card.setAttribute('aria-label', 'Activity calendar');

  const span = spanLabel(activity.firstDate, activity.lastDate);
  const curStreak = Number(totals.currentStreak) || 0;
  const longStreak = Number(totals.longestStreak) || 0;
  const activeDays = Number(totals.activeDays) || 0;
  const heat = [0, 1, 2, 3, 4].map((lvl) => `<span class="ov-heat" data-level="${lvl}" aria-hidden="true"></span>`).join('');

  card.innerHTML = `
      <div class="ov-cal__top">
        <h2 class="ov-cal__title">Activity</h2>
        <div class="ov-cal__range"></div>
      </div>
      <div class="ov-cal__headline">
        <div class="ov-cal__total">
          <span class="ov-cal__total-label"><span class="ov-cal__total-key">Tokens</span> · ${UI.esc(rangeLabel)}${span ? ` · ${UI.esc(span)}` : ''}</span>
          <span class="ov-cal__figure" title="${UI.esc(`${UI.fmtTokensFull(totalTokens)} tokens`)}">${UI.esc(UI.fmtTokens(totalTokens))}</span>
        </div>
        <div class="ov-cal__mix"></div>
      </div>
      <div class="ov-cal__streaks">
        <span class="ov-cal__streak">Current streak <strong>${UI.esc(UI.fmtInt(curStreak))}</strong> ${UI.esc(UI.pluralize(curStreak, 'day'))}</span>
        <span class="ov-cal__sep" aria-hidden="true">·</span>
        <span class="ov-cal__streak">Longest streak <strong>${UI.esc(UI.fmtInt(longStreak))}</strong> ${UI.esc(UI.pluralize(longStreak, 'day'))}</span>
        <span class="ov-cal__sep" aria-hidden="true">·</span>
        <span class="ov-cal__streak"><strong>${UI.esc(UI.fmtInt(messages))}</strong> ${UI.esc(UI.pluralize(messages, 'response'))}</span>
        <span class="ov-cal__sep" aria-hidden="true">·</span>
        <span class="ov-cal__streak"><strong>${UI.esc(UI.fmtInt(activeDays))}</strong> active ${UI.esc(UI.pluralize(activeDays, 'day'))}</span>
      </div>
      <div class="ov-cal__host"></div>
      <div class="ov-cal__foot">
        <span class="ov-cal__legend" aria-label="Activity scale from less to more">
          <span>Less</span>${heat}<span>More</span>
        </span>
        <button type="button" class="link ov-cal__open">Open Activity <span aria-hidden="true">→</span></button>
      </div>`;

  const rangeHost = card.querySelector('.ov-cal__range');
  if (rangeHost) {
    rangeHost.replaceChildren();
    rangeHost.appendChild(UI.rangeSegment(ctx));
  }

  const mixHost = card.querySelector('.ov-cal__mix');
  if (mixHost) {
    mixHost.replaceChildren();
    const note = document.createElement('span');
    note.className = 'ov-cal__mix-note';
    note.textContent = mixSummary(tokens);
    const barHost = document.createElement('div');
    barHost.className = 'ov-cal__mix-bar';
    Charts.stackedBar(barHost, {
      segments: UI.splitTokenMix(tokens),
      height: 6,
      showLegend: false,
      ariaLabel: 'Token mix by bucket',
      formatValue: (v) => UI.fmtTokens(v)
    });
    mixHost.append(note, barHost);
  }

  const calHost = card.querySelector('.ov-cal__host');
  if (calHost) {
    calHost.replaceChildren();
    const activityDaily = Array.isArray(activity.days) ? activity.days : [];
    const fallbackDaily = activityAll && Array.isArray(activityAll.daily) ? activityAll.daily : [];
    const calDays = activityDaily.length ? activityDaily : fallbackDaily;
    const fallbackEnd = activityAll && activityAll.streaks ? activityAll.streaks.lastDate : null;
    const endDate = activity.lastDate || fallbackEnd || UI.todayKey();
    const calMount = document.createElement('div');
    calMount.className = 'ov-cal__cal';
    Charts.dotCalendar(calMount, {
      days: calDays,
      endDate,
      selectedDate: null,
      onSelectDay: (dateKey) => openDayDrawer(ctx, dateKey)
    });
    calHost.appendChild(calMount);
    const aside = buildCalendarAside(activity);
    if (aside) calHost.appendChild(aside);
  }

  const openBtn = card.querySelector('.ov-cal__open');
  if (openBtn) openBtn.addEventListener('click', () => ctx.navigate('activity'));

  hero.appendChild(card);

  // --- Right column: slab + mini ledger cells ---
  const side = document.createElement('div');
  side.className = 'ov-side';
  side.appendChild(buildUsageSlab(windows, ctx, now));
  side.appendChild(buildMiniCells(totals, activity, range));
  hero.appendChild(side);

  return hero;
}

/* ------------------------------------------------------------------ */
/* KPI ledger strip                                                    */
/* ------------------------------------------------------------------ */

function kpiTile(label, valueText, metaText, opts = {}) {
  const titleAttr = opts.title ? ` title="${UI.esc(opts.title)}"` : '';
  const cls = `stat ov-kpi${opts.warn ? ' ov-kpi--warn' : ''}`;
  const meta = metaText ? `<span class="stat__meta">${UI.esc(metaText)}</span>` : '';
  return `<div class="${cls}"><span class="stat__label">${UI.esc(label)}</span><span class="stat__value"${titleAttr}>${UI.esc(valueText)}</span>${meta}</div>`;
}

function buildKpis(totals) {
  const row = document.createElement('div');
  row.className = 'stat-row ov-kpis ov-stats';
  const t = totals.tokens || {};
  const messages = responseCount(totals);
  const tiles = [];

  if (numOrNull(t.total) !== null) {
    const total = Number(t.total);
    tiles.push(kpiTile('Total tokens', UI.fmtTokens(total), mixSummary(t), {
      title: `${UI.fmtTokensFull(total)} tokens`
    }));
  }
  if (totals.messages !== undefined || totals.records !== undefined) {
    tiles.push(kpiTile('Responses', UI.fmtInt(messages), 'assistant messages in range'));
  }
  if (numOrNull(totals.sessions) !== null) {
    const root = Number(totals.rootSessions) || 0;
    const sub = Number(totals.subagentSessions) || 0;
    tiles.push(kpiTile('Sessions', UI.fmtInt(totals.sessions), `${UI.fmtInt(root)} root · ${UI.fmtInt(sub)} subagent`));
  }
  if (numOrNull(totals.prompts) !== null) {
    tiles.push(kpiTile('Prompts', UI.fmtInt(totals.prompts), 'user prompts'));
  }
  if (numOrNull(totals.toolCalls) !== null) {
    const calls = Number(totals.toolCalls);
    const per = messages > 0 ? calls / messages : 0;
    tiles.push(kpiTile('Tool calls', UI.fmtInt(calls), `${per.toFixed(1)} per response`));
  }
  if (numOrNull(totals.errors) !== null) {
    const errors = Number(totals.errors);
    const rate = numOrNull(totals.errorRate);
    tiles.push(kpiTile('Errors', UI.fmtInt(errors), rate === null ? 'error responses' : `${UI.fmtPct(rate * 100, 1)} of responses`, {
      warn: errors > 0,
      title: `${UI.fmtInt(errors)} ${UI.pluralize(errors, 'response')} with errors`
    }));
  }
  if (numOrNull(totals.cacheHitRate) !== null) {
    const hit = Number(totals.cacheHitRate);
    tiles.push(kpiTile('Cache hit rate', UI.fmtPct(hit * 100, 1), `${UI.fmtTokens(Number(t.cacheRead) || 0)} cache read`, {
      title: `${UI.fmtTokens(Number(t.cacheRead) || 0)} cache read of ${UI.fmtTokens(Number(t.total) || 0)} tokens`
    }));
  }
  if (numOrNull(totals.avgResponseMs) !== null) {
    tiles.push(kpiTile('Avg response', UI.fmtMs(totals.avgResponseMs), 'mean duration'));
  }
  if (numOrNull(totals.outputTps) !== null) {
    const tps = Number(totals.outputTps);
    tiles.push(kpiTile('Output speed', `${UI.fmtTokens(Math.round(tps))} tok/s`, 'output + reasoning', {
      title: `${tps.toFixed(1)} tokens per second`
    }));
  }
  if (numOrNull(totals.cost) !== null) {
    tiles.push(kpiTile('Recorded cost', UI.fmtCost(totals.cost), 'reported by LarpCode'));
  }

  row.innerHTML = tiles.join('');
  return row;
}

/* ------------------------------------------------------------------ */
/* Attribution plate                                                   */
/* ------------------------------------------------------------------ */

function shareMeta(share, records, noun = 'responses') {
  const s = numOrNull(share);
  const r = Number(records) || 0;
  const pct = s === null ? '—' : UI.fmtPct(s * 100, 1);
  return `${pct} · ${UI.fmtInt(r)} ${noun}`;
}

function modelMixSegments(models) {
  const top = models.slice(0, 5);
  const rest = models.slice(5);
  const restTokens = rest.reduce((sum, m) => sum + (Number(m.tokens) || 0), 0);
  const segments = top.map((m, i) => ({
    label: String(m.id || 'unknown'),
    value: Number(m.tokens) || 0,
    tone: TONE_CYCLE[i % TONE_CYCLE.length]
  }));
  if (restTokens > 0) segments.push({ label: `Other (${rest.length})`, value: restTokens, tone: 'neutral' });
  return segments;
}

function buildAttrGroup(title, items, opts = {}) {
  const card = document.createElement('section');
  card.className = 'ov-attr__card';
  const head = document.createElement('div');
  head.className = 'ov-attr__card-head';
  const h = document.createElement('h3');
  h.className = 'ov-attr__title';
  h.textContent = title;
  head.appendChild(h);
  if (opts.meta) {
    const m = document.createElement('span');
    m.className = 'ov-attr__meta';
    m.textContent = opts.meta;
    head.appendChild(m);
  }
  card.appendChild(head);

  const rowsHost = document.createElement('div');
  rowsHost.className = 'ov-attr__rows';
  card.appendChild(rowsHost);
  if (items.length) {
    Charts.barRows(rowsHost, {
      items,
      formatValue: opts.formatValue || ((v) => UI.fmtTokens(v)),
      emptyMessage: opts.emptyMessage || 'No data in this range'
    });
  } else {
    const p = document.createElement('p');
    p.className = 'ov-muted';
    p.textContent = opts.emptyMessage || 'No data in this range.';
    rowsHost.appendChild(p);
  }
  if (opts.note) {
    const note = document.createElement('p');
    note.className = 'ov-attr__note';
    note.textContent = opts.note;
    card.appendChild(note);
  }
  return card;
}

function buildModelsGroup(models) {
  const card = document.createElement('section');
  card.className = 'ov-attr__card';
  card.innerHTML = `
      <div class="ov-attr__card-head">
        <h3 class="ov-attr__title">Models</h3>
        <span class="ov-attr__meta">by tokens</span>
      </div>
      <div class="ov-attr__rows"></div>
      <p class="ov-attr__note" hidden></p>`;
  const rowsHost = card.querySelector('.ov-attr__rows');
  const noteEl = card.querySelector('.ov-attr__note');

  if (!models.length) {
    if (rowsHost) {
      const p = document.createElement('p');
      p.className = 'ov-muted';
      p.textContent = 'No model activity in this range.';
      rowsHost.appendChild(p);
    }
    return card;
  }

  const top = models.slice(0, 5);
  const rest = models.slice(5);
  if (rowsHost) {
    rowsHost.replaceChildren();
    Charts.barRows(rowsHost, {
      formatValue: (v) => UI.fmtTokens(v),
      emptyMessage: 'No model activity in this range',
      items: top.map((m, i) => ({
        id: String(m.id || 'unknown'),
        label: String(m.id || 'unknown'),
        value: Number(m.tokens) || 0,
        tone: TONE_CYCLE[i % TONE_CYCLE.length],
        meta: shareMeta(m.share, m.records),
        title: `${String(m.id || 'unknown')} · ${UI.fmtTokensFull(m.tokens || 0)} tokens across ${UI.fmtInt(m.records || 0)} responses`
      }))
    });
  }
  if (noteEl && rest.length) {
    noteEl.hidden = false;
    noteEl.textContent = `+ ${UI.fmtInt(rest.length)} more ${UI.pluralize(rest.length, 'model')} grouped as Other`;
  }
  return card;
}

function buildAttribution(attr, rangeLabel) {
  const a = attr || {};
  const models = Array.isArray(a.models) ? a.models : [];
  const superagents = Array.isArray(a.superagents) ? a.superagents : [];
  const agents = Array.isArray(a.agents) ? a.agents : [];
  const projects = Array.isArray(a.projects) ? a.projects : [];

  const plate = document.createElement('section');
  plate.className = 'card ov-attr';
  plate.innerHTML = `
      <div class="ov-plate__head">
        <h2 class="ov-plate__title">Attribution</h2>
        <span class="ov-attr__meta">by tokens · ${UI.esc(rangeLabel)}</span>
      </div>
      <div class="ov-attr__mix"></div>
      <div class="ov-attr__grid"></div>`;

  const mixHost = plate.querySelector('.ov-attr__mix');
  if (mixHost) {
    if (models.length) {
      Charts.stackedBar(mixHost, {
        segments: modelMixSegments(models),
        height: 8,
        showLegend: false,
        ariaLabel: 'Token share by model',
        formatValue: (v) => UI.fmtTokens(v)
      });
    } else {
      mixHost.remove();
    }
  }

  const grid = plate.querySelector('.ov-attr__grid');
  if (!grid) return plate;
  grid.appendChild(buildModelsGroup(models));

  const saItems = superagents.map((s) => {
    const key = String(s.key || '');
    const label = key === 'main' ? 'Main sessions' : key === 'subagent' ? 'Subagent sessions' : (key || 'Unknown');
    return {
      id: key,
      label,
      value: Number(s.tokens) || 0,
      tone: key === 'subagent' ? 'indigo-soft' : 'clay',
      meta: shareMeta(s.share, s.records),
      title: `${label} · ${UI.fmtTokensFull(s.tokens || 0)} tokens across ${UI.fmtInt(s.records || 0)} responses`
    };
  });
  grid.appendChild(buildAttrGroup('Superagents', saItems, {
    meta: 'main vs subagent',
    emptyMessage: 'No session activity in this range.',
    note: 'Subagent sessions are child sessions spawned by a root session.'
  }));

  const agentItems = agents.slice(0, 10).map((g) => ({
    id: String(g.agent || 'unknown'),
    label: String(g.agent || 'unknown'),
    value: Number(g.tokens) || 0,
    tone: 'clay',
    meta: shareMeta(g.share, g.records),
    title: `${String(g.agent || 'unknown')} · ${UI.fmtTokensFull(g.tokens || 0)} tokens across ${UI.fmtInt(g.records || 0)} responses`
  }));
  const agentNote = agents.length > 10 ? `+ ${UI.fmtInt(agents.length - 10)} more agents not shown` : '';
  grid.appendChild(buildAttrGroup('Agents', agentItems, {
    meta: 'by tokens',
    emptyMessage: 'No agent activity in this range.',
    note: agentNote
  }));

  const projectItems = projects.map((p) => {
    const label = String(p.label || p.path || p.projectId || 'Unknown project');
    return {
      id: String(p.projectId || label),
      label,
      value: Number(p.tokens) || 0,
      tone: 'clay',
      meta: `${shareMeta(p.share, p.sessions, UI.pluralize(Number(p.sessions) || 0, 'session'))}`,
      title: p.path ? `${label} — ${p.path}` : label
    };
  });
  grid.appendChild(buildAttrGroup('Projects', projectItems, {
    meta: 'by tokens',
    emptyMessage: 'No project activity in this range.'
  }));

  return plate;
}

/* ------------------------------------------------------------------ */
/* Lower plates: attribution + insights                                */
/* ------------------------------------------------------------------ */

function buildLower(overview, ctx, range) {
  const wrap = document.createElement('div');
  wrap.className = 'ov-lower';
  const rangeLabel = RANGE_LABELS[range] || 'All time';
  const insights = Array.isArray(overview.insights) ? overview.insights : [];

  wrap.appendChild(buildAttribution(overview.attribution, rangeLabel));

  if (insights.length) {
    const card = document.createElement('section');
    card.className = 'card ov-insights-card';
    card.innerHTML = `
      <div class="ov-plate__head">
        <h2 class="ov-plate__title">Insights</h2>
        <span class="ov-plate__meta">margin notes · ${UI.esc(rangeLabel)}</span>
      </div>
      <ul class="ov-insights"></ul>`;
    const ul = card.querySelector('.ov-insights');
    for (const ins of insights) {
      const item = ins || {};
      const li = document.createElement('li');
      li.className = `ov-insight ov-insight--${safeTone(item.tone)}`;
      const dot = document.createElement('span');
      dot.className = 'ov-insight__dot';
      dot.setAttribute('aria-hidden', 'true');
      const body = document.createElement('div');
      body.className = 'ov-insight__body';
      const title = document.createElement('span');
      title.className = 'ov-insight__title';
      title.textContent = String(item.title || '');
      const detail = document.createElement('span');
      detail.className = 'ov-insight__detail';
      detail.textContent = String(item.detail || '');
      body.append(title, detail);
      li.append(dot, body);
      ul.appendChild(li);
    }
    wrap.appendChild(card);
  } else {
    wrap.classList.add('ov-lower--single');
  }
  return wrap;
}

/* ------------------------------------------------------------------ */
/* Rhythm plate: daily columns + hour × weekday heat                   */
/* ------------------------------------------------------------------ */

function buildRhythm(overview, ctx, range) {
  const plate = document.createElement('section');
  plate.className = 'card ov-heat';
  const series = overview.series || {};
  const daily = Array.isArray(series.daily) ? series.daily : [];
  const weekdayHour = Array.isArray(series.weekdayHour) ? series.weekdayHour : [];
  const rangeLabel = RANGE_LABELS[range] || 'All time';

  plate.innerHTML = `
      <div class="ov-plate__head">
        <h2 class="ov-plate__title">Daily usage</h2>
        <span class="ov-plate__meta">${UI.esc(rangeLabel)} · local time</span>
      </div>
      <div class="ov-heat__body">
        <div class="ov-daily">
          <div class="ov-daily__chart"></div>
          ${range === 'today' ? '<p class="ov-daily__note">Showing today only — switch the range to 7 days or All time for the trend.</p>' : ''}
        </div>
        <div class="ov-heat__block">
          <h3 class="ov-subtitle">Hour × weekday</h3>
          <div class="ov-heat__host"></div>
        </div>
      </div>`;

  const chartHost = plate.querySelector('.ov-daily__chart');
  if (chartHost) {
    chartHost.replaceChildren();
    if (daily.length) {
      Charts.columnChart(chartHost, {
        items: daily.map((d) => {
          const value = Number(d.tokens && d.tokens.total) || 0;
          const recs = Number(d.records) || 0;
          return {
            key: d.date,
            label: UI.fmtDateShort(d.date),
            value,
            title: `${UI.formatDateKey(d.date, { weekday: true, year: true })} · ${UI.fmtTokens(value)} tokens · ${UI.fmtInt(recs)} ${UI.pluralize(recs, 'response')}`
          };
        }),
        height: 150,
        formatValue: (v) => UI.fmtTokens(v),
        ariaLabel: 'Daily token usage'
      });
    } else {
      chartHost.appendChild(UI.emptyState({
        icon: 'barChart',
        title: 'No daily usage in this range',
        message: 'No responses were recorded in the selected range. Widen the range or open Records to inspect the full ledger.',
        actionLabel: 'Open Records',
        onAction: () => ctx.navigate('records')
      }));
    }
  }

  const heatHost = plate.querySelector('.ov-heat__host');
  if (heatHost) {
    heatHost.replaceChildren();
    const hasHeat = weekdayHour.some((d) => (Number(d && d.total) || 0) > 0);
    if (weekdayHour.length && hasHeat) {
      const rows = WEEKDAY_ORDER.map((wd) => ({ key: String(wd), label: WEEKDAYS[wd] }));
      const cols = Array.from({ length: 24 }, (_, h) => ({ key: String(h), label: pad2(h) }));
      const cells = weekdayHour.map((d) => ({
        row: String(Number(d && d.weekday)),
        col: String(Number(d && d.hour)),
        value: Number(d && d.total) || 0,
        records: Number(d && d.records) || 0
      }));
      Charts.heatGrid(heatHost, {
        rows,
        cols,
        cells,
        ariaLabel: 'Token usage by weekday and hour'
      });
    } else {
      const p = document.createElement('p');
      p.className = 'ov-muted';
      p.textContent = 'No weekday / hour pattern in this range.';
      heatHost.appendChild(p);
    }
  }

  return plate;
}

/* ------------------------------------------------------------------ */
/* Empty ledger state                                                  */
/* ------------------------------------------------------------------ */

function buildEmptyLedger(windows, ctx, now) {
  const grid = document.createElement('div');
  grid.className = 'ov-empty-grid';

  const card = document.createElement('section');
  card.className = 'card ov-empty-card';
  const empty = UI.emptyState({
    icon: 'activity',
    title: 'No LarpCode usage recorded yet',
    message: 'Once LarpCode writes assistant responses to its local database, they will appear here after the next sync.',
    actionLabel: 'Open Settings',
    onAction: () => ctx.navigate('settings')
  });
  card.appendChild(empty);

  const actions = document.createElement('div');
  actions.className = 'ov-empty-card__actions';
  const syncBtn = document.createElement('button');
  syncBtn.type = 'button';
  syncBtn.className = 'btn';
  syncBtn.innerHTML = `${UI.icon('sync', 16)}<span>Sync now</span>`;
  syncBtn.addEventListener('click', () => { ctx.refresh({ sync: true }); });
  actions.appendChild(syncBtn);
  card.appendChild(actions);
  grid.appendChild(card);

  const side = document.createElement('div');
  side.className = 'ov-side';
  side.appendChild(buildUsageSlab(windows, ctx, now));
  grid.appendChild(side);
  return grid;
}

/* ------------------------------------------------------------------ */
/* Day drawer                                                          */
/* ------------------------------------------------------------------ */

function openDayDrawer(ctx, dateKey) {
  const host = document.createElement('div');
  host.className = 'ov-drawer';
  host.appendChild(UI.skeleton('detail'));
  ctx.openDrawer({
    title: UI.formatDateKey(dateKey, { weekday: true, year: true }),
    kicker: 'Day detail',
    width: 460,
    content: host
  });
  loadDay(ctx, dateKey, host);
}

async function loadDay(ctx, dateKey, host) {
  let data;
  try {
    data = await ctx.api(`/api/activity/day?date=${encodeURIComponent(dateKey)}`, { signal: ctx.signal });
  } catch (err) {
    if (!host.isConnected) return;
    if (err && err.name === 'AbortError') return;
    host.replaceChildren(UI.errorState(err, () => {
      if (!host.isConnected) return;
      host.replaceChildren(UI.skeleton('detail'));
      loadDay(ctx, dateKey, host);
    }));
    return;
  }
  if (!host.isConnected) return;
  host.replaceChildren(buildDayContent(data || {}, dateKey, ctx));
}

function buildDayContent(data, dateKey, ctx) {
  const wrap = document.createElement('div');
  wrap.className = 'ov-day';
  const totals = data.totals || {};
  const tokens = totals.tokens || {};
  const models = Array.isArray(data.models) ? data.models : [];
  const agents = Array.isArray(data.agents) ? data.agents : [];
  const tools = Array.isArray(data.tools) ? data.tools : [];
  const sessions = Array.isArray(data.sessions) ? data.sessions : [];
  const records = Number(totals.records) || 0;
  const totalTokens = numOrNull(tokens.total) ?? numOrNull(totals.total) ?? 0;

  const tile = (label, value, sub, opts = {}) => {
    const cls = `ov-day-tile${opts.wide ? ' ov-day-tile--wide' : ''}`;
    const vcls = `ov-day-tile__value${opts.danger ? ' ov-day-tile__value--danger' : ''}`;
    const titleAttr = opts.title ? ` title="${UI.esc(opts.title)}"` : '';
    const subHtml = sub ? `<span class="ov-day-tile__sub">${UI.esc(sub)}</span>` : '';
    return `<div class="${cls}"><span class="ov-day-tile__label">${UI.esc(label)}</span><span class="${vcls}"${titleAttr}>${UI.esc(value)}</span>${subHtml}</div>`;
  };

  const tiles = [
    tile('Tokens', UI.fmtTokens(totalTokens), mixSummary(tokens), { wide: true, title: `${UI.fmtTokensFull(totalTokens)} tokens` }),
    tile('Responses', UI.fmtInt(records)),
    tile('Sessions', UI.fmtInt(Number(totals.sessions) || 0)),
    tile('Prompts', UI.fmtInt(Number(totals.prompts) || 0)),
    tile('Errors', UI.fmtInt(Number(totals.errors) || 0), '', { danger: (Number(totals.errors) || 0) > 0 }),
    tile('Tool calls', UI.fmtInt(Number(totals.toolCalls) || 0)),
    tile('Recorded cost', UI.fmtCost(numOrNull(totals.cost) ?? 0))
  ];

  const sections = [];
  if (records === 0) sections.push('<p class="ov-day__empty">No responses recorded on this date.</p>');
  if (totalTokens > 0) sections.push('<section class="ov-day__section"><h3 class="ov-day__heading">Token mix</h3><div class="ov-day__mix"></div></section>');
  if (models.length) sections.push('<section class="ov-day__section"><h3 class="ov-day__heading">Models</h3><div class="ov-day__rows" data-ov-list="models"></div></section>');
  if (agents.length) sections.push('<section class="ov-day__section"><h3 class="ov-day__heading">Agents</h3><div class="ov-day__rows" data-ov-list="agents"></div></section>');
  if (tools.length) sections.push('<section class="ov-day__section"><h3 class="ov-day__heading">Tools</h3><div class="ov-day__rows" data-ov-list="tools"></div></section>');
  sections.push('<section class="ov-day__section"><h3 class="ov-day__heading">Sessions</h3><div class="ov-day__sessions"></div></section>');

  wrap.innerHTML = `<div class="ov-day__tiles">${tiles.join('')}</div>${sections.join('')}<div class="ov-day__foot"></div>`;

  const fmtCompact = (v) => UI.fmtTokens(v);

  const mixEl = wrap.querySelector('.ov-day__mix');
  if (mixEl) {
    Charts.stackedBar(mixEl, {
      segments: UI.splitTokenMix(tokens),
      height: 10,
      showLegend: true,
      ariaLabel: 'Token mix for this day',
      formatValue: fmtCompact
    });
  }

  const modelsEl = wrap.querySelector('[data-ov-list="models"]');
  if (modelsEl) {
    Charts.barRows(modelsEl, {
      formatValue: fmtCompact,
      emptyMessage: 'No model activity',
      items: models.map((m, i) => ({
        id: String(m.id || 'unknown'),
        label: String(m.id || 'unknown'),
        value: Number(m.tokens) || 0,
        tone: TONE_CYCLE[i % TONE_CYCLE.length],
        meta: `${shareMeta(m.share, m.records, 'resp.')}`,
        title: `${String(m.id || 'unknown')} · ${UI.fmtTokensFull(m.tokens || 0)} tokens · ${UI.fmtInt(m.records || 0)} responses`
      }))
    });
  }

  const agentsEl = wrap.querySelector('[data-ov-list="agents"]');
  if (agentsEl) {
    Charts.barRows(agentsEl, {
      formatValue: fmtCompact,
      emptyMessage: 'No agent activity',
      items: agents.map((g) => ({
        id: String(g.agent || 'unknown'),
        label: String(g.agent || 'unknown'),
        value: Number(g.tokens) || 0,
        tone: 'clay',
        meta: shareMeta(g.share, g.records, 'resp.'),
        title: `${String(g.agent || 'unknown')} · ${UI.fmtTokensFull(g.tokens || 0)} tokens · ${UI.fmtInt(g.records || 0)} responses`
      }))
    });
  }

  const toolsEl = wrap.querySelector('[data-ov-list="tools"]');
  if (toolsEl) {
    Charts.barRows(toolsEl, {
      formatValue: fmtCompact,
      emptyMessage: 'No tool calls',
      items: tools.map((t) => {
        const calls = Number(t.calls) || 0;
        return {
          id: String(t.name || 'unknown'),
          label: String(t.name || 'unknown'),
          value: Number(t.tokens) || 0,
          tone: 'clay',
          meta: `${UI.fmtInt(calls)} ${UI.pluralize(calls, 'call')} · ${UI.fmtInt(Number(t.records) || 0)} resp.`,
          title: `${String(t.name || 'unknown')} · ${UI.fmtInt(calls)} calls · ${UI.fmtTokensFull(t.tokens || 0)} tokens across responses that called it`
        };
      })
    });
  }

  const sessEl = wrap.querySelector('.ov-day__sessions');
  if (sessEl) {
    if (sessions.length) {
      const list = document.createElement('div');
      list.className = 'ov-day__session-list';
      for (const s of sessions) {
        const id = String(s.id || '');
        const title = String(s.title || id || 'Untitled session');
        const agent = String(s.agent || 'unknown');
        const sTotal = numOrNull(s.total) ?? numOrNull(s.tokens && s.tokens.total) ?? 0;
        const sRecords = Number(s.records) || 0;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ov-day-session';
        btn.title = `${title} · ${agent} · ${UI.fmtTokensFull(sTotal)} tokens`;

        const main = document.createElement('span');
        main.className = 'ov-day-session__main';
        const titleEl = document.createElement('span');
        titleEl.className = 'ov-day-session__title truncate';
        titleEl.textContent = title;
        const metaEl = document.createElement('span');
        metaEl.className = 'ov-day-session__meta';
        metaEl.textContent = `${agent} · ${UI.fmtInt(sRecords)} ${UI.pluralize(sRecords, 'response')}${s.isSubagent ? ' · subagent' : ''}`;
        main.append(titleEl, metaEl);

        const valEl = document.createElement('span');
        valEl.className = 'ov-day-session__tokens';
        valEl.textContent = UI.fmtTokens(sTotal);

        const chev = document.createElement('span');
        chev.className = 'ov-day-session__chev';
        chev.setAttribute('aria-hidden', 'true');
        chev.innerHTML = UI.icon('chevronRight', 16);

        btn.append(main, valEl, chev);
        btn.addEventListener('click', () => {
          ctx.closeDrawer();
          ctx.navigate('sessions', { session: id });
        });
        list.appendChild(btn);
      }
      sessEl.appendChild(list);
    } else {
      const p = document.createElement('p');
      p.className = 'ov-muted';
      p.textContent = 'No sessions recorded on this day.';
      sessEl.appendChild(p);
    }
  }

  const foot = wrap.querySelector('.ov-day__foot');
  if (foot) {
    const recBtn = document.createElement('button');
    recBtn.type = 'button';
    recBtn.className = 'btn btn--primary';
    recBtn.textContent = 'View records for this day';
    recBtn.addEventListener('click', () => {
      ctx.closeDrawer();
      ctx.navigate('records', { date: dateKey });
    });
    const actBtn = document.createElement('button');
    actBtn.type = 'button';
    actBtn.className = 'btn';
    actBtn.textContent = 'Open in Activity';
    actBtn.addEventListener('click', () => {
      ctx.closeDrawer();
      ctx.navigate('activity', { date: dateKey });
    });
    foot.append(recBtn, actBtn);
  }

  return wrap;
}

/* ------------------------------------------------------------------ */
/* Root + page render                                                  */
/* ------------------------------------------------------------------ */

function buildOverview(overview, activityAll, ctx, range, usageLimits) {
  const root = document.createElement('div');
  root.className = 'page-stack ov-page';
  root.dataset.page = 'overview';

  const status = typeof ctx.getStatus === 'function' ? ctx.getStatus() : null;
  if (status && status.source && status.source.readable === false && status.source.syncing !== true) {
    root.appendChild(buildOfflineBanner(ctx));
  }

  const totals = overview.totals || {};
  const messages = responseCount(totals);
  const windows = overview.windows && (overview.windows.session || overview.windows.week || overview.windows.day)
    ? overview.windows
    : (usageLimits || null);
  const now = numOrNull(overview.now) ?? Date.now();

  if (messages === 0) {
    root.appendChild(buildEmptyLedger(windows, ctx, now));
    return root;
  }

  root.appendChild(buildHero(overview, activityAll || {}, ctx, range, windows, now));
  root.appendChild(buildKpis(totals));
  root.appendChild(buildLower(overview, ctx, range));
  root.appendChild(buildRhythm(overview, ctx, range));
  return root;
}

export async function render(container, ctx) {
  ctx.setActions(null);
  const range = typeof ctx.getRange === 'function' ? ctx.getRange() : 'all';

  let overview = null;
  let activityAll = null;
  try {
    [overview, activityAll] = await Promise.all([
      ctx.api(`/api/overview?range=${encodeURIComponent(range)}`, { signal: ctx.signal }),
      ctx.api('/api/activity', { signal: ctx.signal })
    ]);
  } catch (err) {
    if (!ctx.isCurrent() || (err && err.name === 'AbortError')) return;
    throw err;
  }
  if (!ctx.isCurrent()) return;
  if (!overview || typeof overview !== 'object') throw new Error('Overview response was empty.');

  let usageLimits = null;
  if (!overview.windows) {
    try {
      const usage = await ctx.api('/api/usage?period=24h', { signal: ctx.signal });
      if (!ctx.isCurrent()) return;
      usageLimits = usage && usage.limits ? usage.limits : null;
    } catch (err) {
      if (!ctx.isCurrent() || (err && err.name === 'AbortError')) return;
    }
  }
  if (!ctx.isCurrent()) return;

  const root = buildOverview(overview, activityAll, ctx, range, usageLimits);
  container.replaceChildren(root);
}

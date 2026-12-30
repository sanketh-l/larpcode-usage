import * as UI from '../core.js';
import * as Charts from '../charts.js';

const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TONE_CYCLE = ['clay', 'clay-mid', 'clay-light', 'clay-deep', 'neutral'];
const LIST_LIMIT = 8;
const SESSION_PREVIEW = 4;
const CALENDAR_WEEKS = 53;
const CAL_ARIA = 'Daily activity calendar';
const HOURS_ARIA = 'Activity by hour of day for the selected day';
const HEAT_ARIA = 'All-time activity by weekday and hour';

const HEAT_ROWS = WEEKDAYS_SHORT.map((label, wd) => ({ key: String(wd), label }));
const HEAT_COLS = Array.from({ length: 24 }, (_, h) => ({ key: String(h), label: hourShort(h) }));
const DTF_LONG = new Intl.DateTimeFormat('en-US', {
  weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
});
const DTF_MONTH_YEAR = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' });
const DTF_SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

function pad2(n) {
  return String(Math.trunc(Math.abs(Number(n) || 0))).padStart(2, '0');
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function pos(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function hourLabel(h) {
  const n = Number(h);
  if (!Number.isFinite(n)) return '—';
  return `${pad2(n)}:00`;
}

function hourShort(h) {
  const n = Math.trunc(Number(h));
  if (!Number.isFinite(n) || n < 0 || n > 23) return '';
  const base = n % 12 === 0 ? 12 : n % 12;
  return `${base}${n < 12 ? 'a' : 'p'}`;
}

function longDate(key) {
  const dt = UI.parseDateKey(key);
  if (!dt) return UI.formatDateKey(key, { weekday: true, year: true });
  return DTF_LONG.format(dt);
}

function shortDate(key) {
  const dt = UI.parseDateKey(key);
  return dt ? DTF_SHORT.format(dt) : UI.formatDateKey(key, { year: true });
}

function normalizeKey(raw) {
  const s = String(raw ?? '').trim();
  return UI.parseDateKey(s) ? s : '';
}

function weekStartKey(key) {
  const dt = UI.parseDateKey(key);
  if (!dt) return '';
  const shift = (dt.getDay() + 6) % 7; // Monday-first, matching dotCalendar's default
  return UI.addDaysKey(key, -shift);
}

function calendarDeck(daily, endKey) {
  const days = Array.isArray(daily) ? daily.filter((d) => d && typeof d === 'object') : [];
  const end = normalizeKey(endKey) || UI.todayKey();
  let earliestActive = '';
  for (const day of days) {
    const key = normalizeKey(day.date);
    if (!key || key > end) continue;
    if (pos(day.total) > 0 || pos(day.records) > 0) {
      if (!earliestActive || key < earliestActive) earliestActive = key;
    }
  }
  if (!earliestActive) return { days, ghostKey: '' };
  const spanStart = UI.addDaysKey(weekStartKey(end), -7 * (CALENDAR_WEEKS - 1));
  if (weekStartKey(earliestActive) <= spanStart) return { days, ghostKey: '' };
  // dotCalendar sizes itself from the first active day. A hidden anchor at the
  // left edge keeps a full year of weeks on the plate even when history is short.
  return {
    days: days.concat([{ date: spanStart, total: 1, records: 1 }]),
    ghostKey: spanStart
  };
}

function shareMeta(share, records) {
  const s = Number(share);
  const pct = share === null || share === undefined || !Number.isFinite(s) ? '—' : UI.fmtPct(s * 100, 1);
  return `${pct} · ${UI.fmtInt(num(records))} resp.`;
}

function exportHref(date, format) {
  const fmt = format === 'json' ? 'json' : 'csv';
  return `/api/export?type=records&date=${encodeURIComponent(date)}&format=${fmt}`;
}

function pickInitialDate(activity, params) {
  const fromParam = params && typeof params.date === 'string' ? normalizeKey(params.date) : '';
  if (fromParam) return fromParam;
  const today = UI.todayKey();
  const daily = Array.isArray(activity.daily) ? activity.daily : [];
  const todayRow = daily.find((d) => d && d.date === today);
  if (todayRow && (pos(todayRow.records) > 0 || pos(todayRow.total) > 0)) return today;
  const busiest = activity.peaks && activity.peaks.busiestDay;
  const busiestKey = busiest && typeof busiest.date === 'string' ? normalizeKey(busiest.date) : '';
  return busiestKey || today;
}

function calendarRangeText(daily, fallbackKey) {
  const keys = (Array.isArray(daily) ? daily : [])
    .map((d) => d && normalizeKey(d.date))
    .filter(Boolean)
    .sort();
  const first = keys[0] || fallbackKey;
  const last = keys[keys.length - 1] || fallbackKey;
  const f = (k) => {
    const dt = UI.parseDateKey(k);
    return dt ? DTF_MONTH_YEAR.format(dt) : k;
  };
  const firstLabel = f(first);
  const lastLabel = f(last);
  return firstLabel === lastLabel ? firstLabel : `${firstLabel} – ${lastLabel}`;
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
/* All-time ledger                                                     */
/* ------------------------------------------------------------------ */

function statTile(o) {
  const cls = `stat ac-stat${o.warn ? ' ac-stat--warn' : ''}`;
  const vcls = `stat__value num ac-stat__value${o.valueClass ? ` ${o.valueClass}` : ''}`;
  const titleAttr = o.title ? ` title="${UI.esc(o.title)}"` : '';
  const meta = o.meta ? `<span class="stat__meta">${UI.esc(o.meta)}</span>` : '';
  return `<div class="${cls}"><span class="stat__label">${UI.esc(o.label)}</span><span class="${vcls}"${titleAttr}>${UI.esc(o.value)}</span>${meta}</div>`;
}

function peakMeta(peak) {
  const total = num(peak && peak.total);
  const records = num(peak && peak.records);
  return `${UI.fmtTokens(total)} tokens · ${UI.fmtInt(records)} ${UI.pluralize(records, 'response')}`;
}

function buildStatsHtml(activity) {
  const totals = activity.totals || {};
  const tokens = totals.tokens || {};
  const streaks = activity.streaks || {};
  const peaks = activity.peaks || {};
  const records = pos(totals.records);
  const totalTokens = pos(tokens.total !== undefined && tokens.total !== null ? tokens.total : totals.total);
  const activeDays = pos(totals.activeDays !== undefined ? totals.activeDays : streaks.activeDays);
  const spanDays = pos(streaks.spanDays);
  const cur = pos(streaks.current);
  const longest = pos(streaks.longest);
  const errors = pos(totals.errors);
  const tiles = [];

  tiles.push(statTile({
    label: 'Total tokens',
    value: UI.fmtTokens(totalTokens),
    title: `${UI.fmtTokensFull(totalTokens)} tokens all time`,
    meta: `In ${UI.fmtTokens(pos(tokens.input))} · Out ${UI.fmtTokens(pos(tokens.output))} · Cache ${UI.fmtTokens(pos(tokens.cacheRead))}`
  }));
  tiles.push(statTile({
    label: 'Responses', value: UI.fmtInt(records),
    title: `${UI.fmtInt(records)} assistant ${UI.pluralize(records, 'response')}`, meta: 'assistant responses'
  }));
  tiles.push(statTile({ label: 'Sessions', value: UI.fmtInt(pos(totals.sessions)), meta: 'with recorded activity' }));
  tiles.push(statTile({ label: 'Prompts', value: UI.fmtInt(pos(totals.prompts)), meta: 'user prompts' }));
  tiles.push(statTile({
    label: 'Active days', value: UI.fmtInt(activeDays),
    title: `${UI.fmtInt(activeDays)} active ${UI.pluralize(activeDays, 'day')} in a ${UI.fmtInt(spanDays)}-day span`,
    meta: `of ${UI.fmtInt(spanDays)}-day span`
  }));
  tiles.push(statTile({ label: 'Current streak', value: UI.fmtInt(cur), meta: `${UI.pluralize(cur, 'day')} in a row` }));
  tiles.push(statTile({ label: 'Longest streak', value: UI.fmtInt(longest), meta: `best ${UI.pluralize(longest, 'run')}` }));

  const bd = peaks.busiestDay;
  if (bd && normalizeKey(bd.date)) {
    tiles.push(statTile({
      label: 'Busiest day', value: UI.fmtDateShort(bd.date), valueClass: 'ac-stat__value--text',
      title: `${longDate(bd.date)} — ${peakMeta(bd)}`, meta: peakMeta(bd)
    }));
  } else {
    tiles.push(statTile({ label: 'Busiest day', value: '—', meta: 'no responses yet' }));
  }

  const bh = peaks.busiestHour;
  const bhHour = bh ? Number(bh.hour) : NaN;
  if (bh && Number.isFinite(bhHour) && bhHour >= 0 && bhHour <= 23) {
    tiles.push(statTile({
      label: 'Busiest hour', value: hourLabel(bhHour),
      title: `${hourLabel(bhHour)}–${hourLabel((Math.trunc(bhHour) + 1) % 24)} — ${peakMeta(bh)}`, meta: peakMeta(bh)
    }));
  } else {
    tiles.push(statTile({ label: 'Busiest hour', value: '—', meta: 'no responses yet' }));
  }

  const bw = peaks.busiestWeekday;
  const bwDay = bw ? Number(bw.weekday) : NaN;
  const bwName = Number.isInteger(bwDay) && bwDay >= 0 && bwDay <= 6 ? WEEKDAYS_LONG[bwDay] : '';
  if (bw && bwName) {
    tiles.push(statTile({
      label: 'Busiest weekday', value: bwName, valueClass: 'ac-stat__value--text',
      title: `${bwName} — ${peakMeta(bw)}`, meta: peakMeta(bw)
    }));
  } else {
    tiles.push(statTile({ label: 'Busiest weekday', value: '—', meta: 'no responses yet' }));
  }

  const toolCalls = pos(totals.toolCalls);
  tiles.push(statTile({
    label: 'Tool calls', value: UI.fmtInt(toolCalls), meta: `${UI.pluralize(toolCalls, 'call')} across responses`
  }));

  const errMeta = records > 0 ? `${UI.fmtPct((errors / records) * 100, 1)} of responses` : 'no responses yet';
  tiles.push(statTile({
    label: 'Errors', value: UI.fmtInt(errors), warn: errors > 0,
    title: `${UI.fmtInt(errors)} ${UI.pluralize(errors, 'response')} with errors`, meta: errMeta
  }));
  tiles.push(statTile({ label: 'Recorded cost', value: UI.fmtCost(pos(totals.cost)), meta: 'reported by LarpCode' }));
  return tiles.join('');
}

/* ------------------------------------------------------------------ */
/* Weekday × hour heat grid                                            */
/* ------------------------------------------------------------------ */

function buildHeatCells(weekdayHour) {
  const cells = [];
  let busiest = null;
  const list = Array.isArray(weekdayHour) ? weekdayHour : [];
  for (const wh of list) {
    if (!wh || typeof wh !== 'object') continue;
    const wd = Number(wh.weekday);
    const hr = Number(wh.hour);
    if (!Number.isInteger(wd) || wd < 0 || wd > 6 || !Number.isInteger(hr) || hr < 0 || hr > 23) continue;
    const total = pos(wh.total);
    const records = pos(wh.records);
    const title = `${WEEKDAYS_LONG[wd]} ${hourLabel(hr)} — ${UI.fmtTokens(total)} tokens, ${UI.fmtInt(records)} ${UI.pluralize(records, 'response')}`;
    cells.push({ row: String(wd), col: String(hr), key: `${wd}:${hr}`, value: total, records, title });
    if (records > 0 || total > 0) {
      const slotIdx = wd * 24 + hr;
      const bestIdx = busiest ? busiest.weekday * 24 + busiest.hour : Infinity;
      if (!busiest || total > busiest.total ||
        (total === busiest.total && (records > busiest.records || (records === busiest.records && slotIdx < bestIdx)))) {
        busiest = { weekday: wd, hour: hr, total, records };
      }
    }
  }
  return { cells, busiest };
}

function weekSummaryText(busiest) {
  if (!busiest) return 'Busiest slot: — no activity recorded yet';
  return `Busiest slot: ${WEEKDAYS_SHORT[busiest.weekday]} ${hourLabel(busiest.hour)} · ${UI.fmtTokens(busiest.total)} tokens`;
}

function slotPickText(info) {
  if (!info) return 'Select a cell to inspect a slot';
  const wd = Number(info.row);
  const hr = Number(info.col);
  const total = pos(info.value);
  const records = pos(info.records);
  const dayName = Number.isInteger(wd) && wd >= 0 && wd <= 6 ? WEEKDAYS_LONG[wd] : '—';
  return `${dayName} ${hourLabel(hr)} — ${UI.fmtInt(records)} ${UI.pluralize(records, 'response')} · ${UI.fmtTokens(total)} tokens`;
}

/* ------------------------------------------------------------------ */
/* Selected day folio                                                  */
/* ------------------------------------------------------------------ */

function dayStat(label, value, title = '', warn = false) {
  const titleAttr = title ? ` title="${UI.esc(title)}"` : '';
  return `<div class="ac-daystat${warn ? ' ac-daystat--warn' : ''}"><span class="ac-daystat__label">${UI.esc(label)}</span><span class="ac-daystat__value num"${titleAttr}>${UI.esc(value)}</span></div>`;
}

function moreNote(noun, count) {
  if (!(count > LIST_LIMIT)) return '';
  const extra = count - LIST_LIMIT;
  return `+ ${UI.fmtInt(extra)} more ${UI.pluralize(extra, noun)} not shown`;
}

function panelHtml(key, title, meta) {
  return `
    <section class="ac-panel ac-breakdown__panel" aria-labelledby="ac-panel-${key}">
      <div class="ac-panel__head">
        <h3 class="ac-panel__title" id="ac-panel-${key}">${UI.esc(title)}</h3>
        <span class="ac-panel__meta">${UI.esc(meta)}</span>
      </div>
      <div class="ac-panel__host" data-ac-panel="${key}"></div>
      <p class="ac-panel__note" data-note-for="${key}"></p>
    </section>`;
}

function sessionRowHtml(s, extra = false) {
  const row = s && typeof s === 'object' ? s : {};
  const id = row.id === null || row.id === undefined ? '' : String(row.id);
  const title = String(row.title || '') || id || 'Untitled session';
  const agent = String(row.agent || '') || 'unknown';
  const project = String(row.project || '') || '—';
  const records = pos(row.records);
  const total = pos(row.total !== undefined && row.total !== null ? row.total : (row.tokens && row.tokens.total));
  const started = row.startedAt;
  const ended = row.endedAt;
  const t1 = UI.fmtTime(started);
  const t2 = UI.fmtTime(ended);
  const range = num(ended) > num(started) && t2 !== t1 && t2 !== '—' ? `${t1} – ${t2}` : t1;
  const subagent = row.isSubagent ? ` ${UI.badge('Subagent', 'clay')}` : '';
  const rowClass = `ac-sess is-clickable${extra ? ' ac-sess--extra' : ''}`;
  return `
    <li class="${rowClass}" data-session="${UI.esc(id)}">
      <div class="ac-sess__cell ac-sess__cell--main">
        <button type="button" class="ac-sess__open" data-session="${UI.esc(id)}" title="${UI.esc(title)}">${UI.esc(title)}</button>
        <div class="ac-sess__meta">
          <span class="ac-sess__agent">${UI.esc(agent)}</span>
          <span class="ac-sess__project" title="${UI.esc(project)}">${UI.esc(project)}</span>${subagent}
          <span class="ac-sess__time">${UI.esc(range)}</span>
        </div>
      </div>
      <div class="ac-sess__cell ac-sess__cell--data">
        <span class="ac-sess__tokens" title="${UI.esc(`${UI.fmtTokensFull(total)} tokens`)}">${UI.esc(UI.fmtTokens(total))}</span>
        <span class="ac-sess__resp">${UI.esc(UI.fmtInt(records))} resp.</span>
      </div>
    </li>`;
}

function buildDayCard(day, dateKey, activity, ctx, selectDay) {
  const totals = day.totals || {};
  const tokens = totals.tokens || {};
  const totalTokens = pos(tokens.total !== undefined && tokens.total !== null ? tokens.total : totals.total);
  const records = pos(totals.records);
  const errors = pos(totals.errors);
  const isToday = dateKey === UI.todayKey();
  const sessions = Array.isArray(day.sessions) ? day.sessions : [];
  const busiest = activity && activity.peaks && activity.peaks.busiestDay && normalizeKey(activity.peaks.busiestDay.date)
    ? activity.peaks.busiestDay : null;

  const card = document.createElement('section');
  card.className = 'ac-detail';
  card.setAttribute('aria-labelledby', 'ac-detail-title');

  const head = `
    <header class="ac-detail__head">
      <div class="ac-detail__heading">
        <div class="ac-detail__title-row">
          <h2 class="ac-detail__title ac-detail__date" id="ac-detail-title">${UI.esc(longDate(dateKey))}</h2>
          ${isToday ? UI.badge('Today', 'clay') : ''}
        </div>
        <p class="ac-detail__folio">${UI.esc(shortDate(dateKey))} · day folio</p>
      </div>
      <div class="ac-detail__actions">
        <button type="button" class="btn btn--sm ac-detail__records">${UI.icon('list', 14)}<span>View records</span></button>
        <a class="btn btn--sm ac-export-day" data-format="csv" href="${UI.esc(exportHref(dateKey, 'csv'))}" download>${UI.icon('download', 14)}<span>Export CSV</span></a>
        <a class="btn btn--sm ac-export-day" data-format="json" href="${UI.esc(exportHref(dateKey, 'json'))}" download>${UI.icon('file', 14)}<span>Export JSON</span></a>
      </div>
    </header>`;

  if (records <= 0) {
    card.innerHTML = `${head}<div class="ac-detail__body ac-detail__body--empty"></div>`;
  } else {
    const dayTiles = [
      dayStat('Tokens', UI.fmtTokens(totalTokens), `${UI.fmtTokensFull(totalTokens)} tokens`),
      dayStat('Responses', UI.fmtInt(records), `${UI.fmtInt(records)} ${UI.pluralize(records, 'response')}`),
      dayStat('Sessions', UI.fmtInt(pos(totals.sessions))),
      dayStat('Prompts', UI.fmtInt(pos(totals.prompts))),
      dayStat('Tool calls', UI.fmtInt(pos(totals.toolCalls))),
      dayStat('Errors', UI.fmtInt(errors), `${UI.fmtInt(errors)} ${UI.pluralize(errors, 'response')} with errors`, errors > 0),
      dayStat('Recorded cost', UI.fmtCost(pos(totals.cost)))
    ];
    const count = sessions.length;
    const hasExtra = count > SESSION_PREVIEW;
    const extraCount = Math.max(0, count - SESSION_PREVIEW);
    const sessionsHtml = count
      ? `<ol class="ac-sessions" id="ac-session-index">${sessions.map((s, i) => sessionRowHtml(s, i >= SESSION_PREVIEW)).join('')}</ol>
         ${hasExtra ? `<button type="button" class="ac-sessions__more" aria-expanded="false" aria-controls="ac-session-index">
           <span class="ac-sessions__more-label">Show all ${UI.esc(UI.fmtInt(count))} sessions</span>
           <span class="ac-sessions__more-count">+${UI.esc(UI.fmtInt(extraCount))} more</span>
           ${UI.icon('chevronDown', 14)}
         </button>` : ''}`
      : '<p class="ac-note ac-sessions ac-sessions--empty">No sessions recorded on this day.</p>';
    card.innerHTML = `${head}
      <div class="ac-detail__body">
        <div class="ac-daystats">${dayTiles.join('')}</div>
        <section class="ac-mix" aria-labelledby="ac-mix-title">
          <div class="ac-section-head ac-mix__head">
            <h3 class="ac-mix__title" id="ac-mix-title">Token mix</h3>
            <span class="ac-mix__total" title="${UI.esc(`${UI.fmtTokensFull(totalTokens)} tokens`)}">${UI.esc(UI.fmtTokens(totalTokens))} tokens</span>
          </div>
          <div class="ac-mix__host"></div>
        </section>
        <section class="ac-day-sessions" aria-labelledby="ac-sessions-title">
          <div class="ac-section-head ac-day-sessions__head">
            <h3 class="ac-day-sessions__title" id="ac-sessions-title">Sessions that day</h3>
            <span class="ac-day-sessions__count">${UI.esc(UI.fmtInt(count))} ${UI.esc(UI.pluralize(count, 'session'))}</span>
          </div>
          ${sessionsHtml}
        </section>
      </div>`;
  }

  const recBtn = card.querySelector('.ac-detail__records');
  if (recBtn) recBtn.addEventListener('click', () => ctx.navigate('records', { date: dateKey }));

  if (records <= 0) {
    const body = card.querySelector('.ac-detail__body');
    if (body) {
      body.appendChild(UI.emptyState({
        icon: 'calendar',
        title: 'Nothing recorded on this day',
        message: `${longDate(dateKey)} has no assistant responses in the ledger. Pick another day on the calendar or jump to the busiest day.`,
        actionLabel: busiest ? 'Jump to busiest day' : '',
        onAction: busiest ? () => selectDay(busiest.date) : null
      }));
    }
    return card;
  }

  const mixHost = card.querySelector('.ac-mix__host');
  if (mixHost) {
    Charts.stackedBar(mixHost, {
      segments: UI.splitTokenMix(tokens),
      height: 12,
      showLegend: true,
      ariaLabel: 'Token mix for this day',
      formatValue: (v) => UI.fmtTokens(v)
    });
  }

  const list = card.querySelector('.ac-sessions');
  if (list && list.tagName === 'OL') {
    const openSession = (id) => { if (id) ctx.navigate('sessions', { session: id }); };
    list.addEventListener('click', (e) => {
      const li = e.target && typeof e.target.closest === 'function' ? e.target.closest('li[data-session]') : null;
      if (li) openSession(li.getAttribute('data-session'));
    });
    const more = card.querySelector('.ac-sessions__more');
    if (more) {
      const moreLabel = more.querySelector('.ac-sessions__more-label');
      const moreCount = more.querySelector('.ac-sessions__more-count');
      more.addEventListener('click', () => {
        const expanded = list.classList.toggle('ac-sessions--expanded');
        more.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        if (moreLabel) moreLabel.textContent = expanded ? 'Show fewer sessions' : `Show all ${UI.fmtInt(sessions.length)} sessions`;
        if (moreCount) moreCount.hidden = expanded;
      });
    }
  }
  return card;
}

/* ------------------------------------------------------------------ */
/* Page render                                                         */
/* ------------------------------------------------------------------ */

export async function render(container, ctx) {
  const root = document.createElement('div');
  root.className = 'page-stack ac-page';
  root.dataset.page = 'activity';
  root.append(UI.skeleton('cards'), UI.skeleton('calendar'), UI.skeleton('detail'));
  container.replaceChildren(root);

  let activity;
  try {
    activity = await ctx.api('/api/activity', { signal: ctx.signal });
  } catch (err) {
    if (!ctx.isCurrent() || (err && err.name === 'AbortError')) return;
    throw err;
  }
  if (!ctx.isCurrent()) return;
  if (!activity || typeof activity !== 'object') throw new Error('Activity response was empty.');

  const daily = Array.isArray(activity.daily) ? activity.daily : [];
  const heat = buildHeatCells(activity.weekdayHour);
  const wholeEmpty = pos(activity.totals && activity.totals.records) <= 0;
  const calendarEnd = (activity.streaks && activity.streaks.lastDate) || UI.todayKey();
  const calendar = calendarDeck(daily, calendarEnd);

  const state = {
    selectedDate: pickInitialDate(activity, ctx.params),
    currentDay: null,
    dayError: null,
    dayLoading: false,
    daySeq: 0,
    selectedHour: null,
    hoverHour: null,
    selectedSlot: null,
    calendarAtEnd: true
  };

  /* ---------- persistent DOM ---------- */

  const spread = document.createElement('div');
  spread.className = 'ac-spread';
  const ledgerColumn = document.createElement('div');
  ledgerColumn.className = 'ac-spread__ledger';

  const calHost = document.createElement('div');
  calHost.className = 'ac-cal__host';

  const calCard = document.createElement('section');
  calCard.className = 'ac-cal';
  calCard.setAttribute('aria-labelledby', 'ac-cal-title');
  const heatSquares = [0, 1, 2, 3, 4]
    .map((lvl) => `<span class="ac-heat" data-level="${lvl}" aria-hidden="true"></span>`)
    .join('');
  calCard.innerHTML = `
    <div class="ac-cal__head">
      <div class="ac-cal__heading">
        <h2 class="ac-cal__title" id="ac-cal-title">Activity calendar</h2>
        <p class="ac-cal__hint">Past year · Select a day to inspect its folio</p>
      </div>
      <span class="ac-cal__range" title="Recorded activity range">${UI.esc(calendarRangeText(daily, state.selectedDate))}</span>
    </div>`;
  calCard.appendChild(calHost);
  const calFoot = document.createElement('div');
  calFoot.className = 'ac-cal__foot';
  calFoot.innerHTML = `<div class="ac-cal__legend" aria-label="Activity scale from less to more"><span>Less</span>${heatSquares}<span>More</span></div>`;
  calCard.appendChild(calFoot);

  const detailHost = document.createElement('div');
  detailHost.className = 'ac-detail-host';

  const totalsSection = document.createElement('section');
  totalsSection.className = 'ac-totals';
  totalsSection.setAttribute('aria-labelledby', 'ac-totals-title');
  const statsHost = document.createElement('div');
  statsHost.className = 'ac-stats';
  statsHost.innerHTML = buildStatsHtml(activity);
  const streaks = activity.streaks || {};
  const activeDays = pos((activity.totals && activity.totals.activeDays) !== undefined ? activity.totals.activeDays : streaks.activeDays);
  totalsSection.innerHTML = `
    <div class="ac-section-head ac-totals__head">
      <h2 class="ac-totals__title" id="ac-totals-title">All-time tally</h2>
      <span class="ac-totals__meta">${UI.esc(UI.fmtInt(activeDays))} active ${UI.esc(UI.pluralize(activeDays, 'day'))} · ${UI.esc(UI.fmtInt(pos(streaks.spanDays)))}-day span</span>
    </div>`;
  totalsSection.appendChild(statsHost);

  ledgerColumn.append(calCard, totalsSection);
  spread.append(ledgerColumn, detailHost);

  const hoursMeta = document.createElement('p');
  hoursMeta.className = 'ac-hours__meta';
  hoursMeta.setAttribute('aria-live', 'polite');
  hoursMeta.textContent = 'Select an hour to see its totals';

  const hoursHost = document.createElement('div');
  hoursHost.className = 'ac-hours__host';

  const hoursTitle = document.createElement('h2');
  hoursTitle.className = 'ac-hours__title';
  hoursTitle.id = 'ac-hours-title';

  const hoursHead = document.createElement('div');
  hoursHead.className = 'ac-hours__head';
  hoursHead.append(hoursTitle, hoursMeta);

  const hoursCard = document.createElement('section');
  hoursCard.className = 'ac-hours';
  hoursCard.setAttribute('aria-labelledby', 'ac-hours-title');
  hoursCard.append(hoursHead, hoursHost);

  const rhythmMeta = document.createElement('span');
  rhythmMeta.className = 'ac-panel__meta';

  const rhythmHost = document.createElement('div');
  rhythmHost.className = 'ac-rhythm__host';

  const rhythmTitle = document.createElement('h3');
  rhythmTitle.className = 'ac-panel__title';
  rhythmTitle.id = 'ac-rhythm-title';
  rhythmTitle.textContent = 'Day rhythm';

  const rhythmHead = document.createElement('div');
  rhythmHead.className = 'ac-panel__head';
  rhythmHead.append(rhythmTitle, rhythmMeta);
  rhythmHead.setAttribute('aria-labelledby', 'ac-rhythm-title');

  const rhythmCard = document.createElement('section');
  rhythmCard.className = 'ac-panel ac-rhythm ac-rhythm__card';
  rhythmCard.setAttribute('aria-labelledby', 'ac-rhythm-title');
  rhythmCard.append(rhythmHead, rhythmHost);

  const weekPick = document.createElement('p');
  weekPick.className = 'ac-weekgrid__pick';
  weekPick.setAttribute('aria-live', 'polite');
  weekPick.textContent = 'Select a cell to inspect a slot';

  const weekGridHost = document.createElement('div');
  weekGridHost.className = 'ac-weekgrid__host ac-heat';

  const weekSummary = document.createElement('p');
  weekSummary.className = 'ac-weekgrid__summary';
  weekSummary.textContent = weekSummaryText(heat.busiest);

  const weekTitle = document.createElement('h3');
  weekTitle.className = 'ac-panel__title';
  weekTitle.id = 'ac-weekgrid-title';
  weekTitle.textContent = 'Weekday × hour — all time';

  const weekHeading = document.createElement('div');
  weekHeading.className = 'ac-weekgrid__heading';
  weekHeading.append(weekTitle, weekSummary);

  const weekHead = document.createElement('div');
  weekHead.className = 'ac-panel__head ac-weekgrid__head';
  weekHead.append(weekHeading, weekPick);

  const weekCard = document.createElement('section');
  weekCard.className = 'ac-panel ac-weekgrid';
  weekCard.setAttribute('aria-labelledby', 'ac-weekgrid-title');
  weekCard.append(weekHead, weekGridHost);

  const lower = document.createElement('div');
  lower.className = 'ac-lower';
  lower.append(rhythmCard, weekCard);

  const breakdownSection = document.createElement('section');
  breakdownSection.className = 'ac-breakdown';
  breakdownSection.setAttribute('aria-label', 'Selected day breakdown');
  breakdownSection.innerHTML = [
    panelHtml('models', 'Top models', 'by tokens'),
    panelHtml('agents', 'Top agents', 'by tokens'),
    panelHtml('projects', 'Top projects', 'by tokens'),
    panelHtml('tools', 'Top tools', 'by calls')
  ].join('');

  /* ---------- URL + export sync ---------- */

  let exportLink = null;

  function syncUrl(date) {
    try {
      history.replaceState(null, '', `#/activity?date=${encodeURIComponent(date)}`);
    } catch { /* history API unavailable */ }
    if (ctx.params && typeof ctx.params === 'object') ctx.params.date = date;
  }

  function buildTopbarExport(date) {
    const a = document.createElement('a');
    a.className = 'btn btn--sm ac-export-day';
    a.dataset.format = 'csv';
    a.setAttribute('download', '');
    a.setAttribute('href', exportHref(date, 'csv'));
    a.innerHTML = `${UI.icon('download', 14)}<span>Export day CSV</span>`;
    exportLink = a;
    return a;
  }

  function syncExportLinks(date) {
    if (exportLink) exportLink.setAttribute('href', exportHref(date, 'csv'));
    for (const a of root.querySelectorAll('a.ac-export-day[data-format]')) {
      const fmt = a.getAttribute('data-format') === 'json' ? 'json' : 'csv';
      a.setAttribute('href', exportHref(date, fmt));
    }
  }

  /* ---------- calendar ---------- */

  let calScroller = null;

  function syncMonthClip() {
    if (!calScroller) return;
    const sr = calScroller.getBoundingClientRect();
    const range = document.createRange();
    for (const label of calHost.querySelectorAll('.dot-cal__month')) {
      if (!label.textContent.trim()) continue;
      range.selectNodeContents(label);
      const tr = range.getBoundingClientRect();
      const clipped = tr.width > 0 && (
        (tr.left < sr.left - 0.5 && tr.right > sr.left + 1)
        || (tr.left < sr.right - 1 && tr.right > sr.right + 0.5)
      );
      label.classList.toggle('is-clipped', clipped);
    }
  }

  function pinCalendarEnd() {
    if (!calScroller) return;
    calScroller.scrollLeft = Math.max(0, calScroller.scrollWidth - calScroller.clientWidth);
  }

  function onCalendarResize() {
    if (!state.calendarAtEnd) return;
    requestAnimationFrame(pinCalendarEnd);
  }

  window.addEventListener('resize', onCalendarResize);

  function renderCalendar() {
    calHost.replaceChildren();
    Charts.dotCalendar(calHost, {
      days: calendar.days,
      endDate: calendarEnd,
      selectedDate: state.selectedDate,
      onSelectDay: (key) => { selectDay(key); },
      ariaLabel: CAL_ARIA
    });
    if (calendar.ghostKey) {
      const ghost = calHost.querySelector(`.dot-cal__cell[data-date="${calendar.ghostKey}"]`);
      if (ghost) {
        ghost.setAttribute('data-level', '-1');
        ghost.setAttribute('data-ac-ghost', 'true');
        ghost.setAttribute('aria-hidden', 'true');
        ghost.removeAttribute('data-date');
        ghost.removeAttribute('title');
        ghost.removeAttribute('aria-label');
        ghost.removeAttribute('aria-pressed');
        ghost.disabled = true;
        ghost.tabIndex = -1;
      }
    }
    calScroller = calHost.querySelector('.dot-cal__scroll');
    if (!calScroller) return;
    pinCalendarEnd();
    const selectedCell = calHost.querySelector('.dot-cal__cell.is-selected');
    if (selectedCell) {
      const sr = calScroller.getBoundingClientRect();
      const cr = selectedCell.getBoundingClientRect();
      if (cr.left < sr.left + 4 || cr.right > sr.right - 4) {
        calScroller.scrollLeft += (cr.left - sr.left) - 56;
      }
    }
    syncMonthClip();
    state.calendarAtEnd = calScroller.scrollLeft + calScroller.clientWidth >= calScroller.scrollWidth - 28;
    calScroller.addEventListener('scroll', () => {
      state.calendarAtEnd = calScroller.scrollLeft + calScroller.clientWidth >= calScroller.scrollWidth - 28;
      syncMonthClip();
    }, { passive: true });
  }

  function markCalendarSelection(key) {
    for (const cell of calHost.querySelectorAll('.dot-cal__cell[data-date]')) {
      const on = cell.getAttribute('data-date') === key;
      cell.classList.toggle('is-selected', on);
      cell.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  /* ---------- hours ---------- */

  function updateHoursTitle() {
    hoursTitle.textContent = `Hours on ${UI.formatDateKey(state.selectedDate, { weekday: true, year: true })}`;
  }

  function hourInfo(hour) {
    const list = state.currentDay && Array.isArray(state.currentDay.hourly) ? state.currentDay.hourly : [];
    for (const entry of list) {
      if (entry && Number(entry.hour) === Number(hour)) {
        return { total: pos(entry.total), records: pos(entry.records) };
      }
    }
    return { total: 0, records: 0 };
  }

  function updateHoursMeta() {
    const h = state.hoverHour !== null ? state.hoverHour : state.selectedHour;
    if (h === null || h === undefined || !state.currentDay) {
      hoursMeta.textContent = 'Select an hour to see its totals';
      hoursMeta.classList.remove('ac-hours__meta--active');
      return;
    }
    const info = hourInfo(h);
    hoursMeta.textContent = `${hourLabel(h)} — ${UI.fmtInt(info.records)} ${UI.pluralize(info.records, 'response')} · ${UI.fmtTokens(info.total)} tokens`;
    hoursMeta.classList.add('ac-hours__meta--active');
  }

  function hourlySeries() {
    const out = [];
    for (let h = 0; h < 24; h++) out.push({ hour: h, total: 0, records: 0 });
    if (!state.currentDay) return out;
    const list = Array.isArray(state.currentDay.hourly) ? state.currentDay.hourly : [];
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue;
      const h = Number(entry.hour);
      if (Number.isInteger(h) && h >= 0 && h <= 23) {
        out[h].total = pos(entry.total);
        out[h].records = pos(entry.records);
      }
    }
    return out;
  }

  function renderHoursSkeleton() {
    hoursHost.replaceChildren();
    const sk = document.createElement('div');
    sk.className = 'skeleton skeleton--block ac-hours__skeleton';
    sk.setAttribute('aria-hidden', 'true');
    hoursHost.appendChild(sk);
    updateHoursMeta();
    renderRhythm();
  }

  function renderHoursChart(opts = {}) {
    hoursHost.replaceChildren();
    if (!state.currentDay) {
      if (state.dayError) {
        const note = document.createElement('p');
        note.className = 'ac-note';
        note.textContent = 'Hourly totals are unavailable for this day.';
        hoursHost.appendChild(note);
      }
      return;
    }
    Charts.hourDots(hoursHost, {
      hours: hourlySeries(),
      selectedHour: state.selectedHour,
      onSelectHour: (h) => onHourSelect(h),
      ariaLabel: HOURS_ARIA
    });
    if (opts.focusHour !== undefined && opts.focusHour !== null) {
      const cell = hoursHost.querySelector(`.hour-dots__cell[data-hour="${Number(opts.focusHour)}"]`);
      if (cell && typeof cell.focus === 'function') {
        try { cell.focus({ preventScroll: true }); } catch { /* ignore */ }
      }
    }
  }

  function renderHours() {
    updateHoursTitle();
    if (!state.currentDay && state.dayLoading) {
      renderHoursSkeleton();
      return;
    }
    renderHoursChart();
    updateHoursMeta();
    renderRhythm();
  }

  function onHourSelect(hour) {
    const h = Number(hour);
    if (!Number.isFinite(h)) return;
    state.selectedHour = state.selectedHour === h ? null : h;
    state.hoverHour = null;
    renderHoursChart({ focusHour: h });
    updateHoursMeta();
  }

  hoursHost.addEventListener('mouseover', (e) => {
    const cell = e.target && typeof e.target.closest === 'function' ? e.target.closest('.hour-dots__cell') : null;
    if (!cell) return;
    const h = Number(cell.getAttribute('data-hour'));
    if (!Number.isFinite(h) || state.hoverHour === h) return;
    state.hoverHour = h;
    updateHoursMeta();
  });

  hoursHost.addEventListener('mouseleave', () => {
    if (state.hoverHour === null) return;
    state.hoverHour = null;
    updateHoursMeta();
  });

  /* ---------- day rhythm ---------- */

  function renderRhythm() {
    if (!rhythmHost || !rhythmMeta) return;
    rhythmMeta.textContent = `tokens by hour · ${shortDate(state.selectedDate)}`;
    rhythmHost.replaceChildren();
    if (state.dayLoading || (!state.currentDay && !state.dayError)) {
      rhythmHost.innerHTML = '<div class="skeleton skeleton--block ac-rhythm__skeleton" aria-hidden="true"></div>';
      return;
    }
    if (state.dayError) {
      rhythmHost.innerHTML = '<p class="ac-note">Hourly rhythm is unavailable for this day.</p>';
      return;
    }
    if (!state.currentDay) {
      rhythmHost.innerHTML = '<p class="ac-note">Select a day to inspect its hourly rhythm.</p>';
      return;
    }
    const series = hourlySeries();
    if (!series.some((h) => h.total > 0 || h.records > 0)) {
      rhythmHost.innerHTML = '<p class="ac-note">No hourly activity recorded on this day.</p>';
      return;
    }
    Charts.columnChart(rhythmHost, {
      height: 148,
      ariaLabel: `Tokens by hour on ${shortDate(state.selectedDate)}`,
      formatValue: (v) => UI.fmtTokens(v),
      items: series.map((h) => ({
        key: String(h.hour),
        label: hourShort(h.hour),
        value: h.total,
        title: `${hourLabel(h.hour)} — ${UI.fmtTokens(h.total)} tokens · ${UI.fmtInt(h.records)} ${UI.pluralize(h.records, 'response')}`
      }))
    });
  }

  /* ---------- weekday × hour heat grid ---------- */

  function renderWeekGrid() {
    weekGridHost.replaceChildren();
    Charts.heatGrid(weekGridHost, {
      cells: heat.cells,
      rows: HEAT_ROWS,
      cols: HEAT_COLS,
      selectedKey: state.selectedSlot,
      onSelect: (key, info) => {
        state.selectedSlot = state.selectedSlot === key ? null : key;
        renderWeekGrid();
        if (state.selectedSlot) {
          updateWeekPick({ row: info.row, col: info.col, value: info.value, records: info.records });
        } else {
          updateWeekPick(null);
        }
        const focusKey = state.selectedSlot || key;
        const cell = weekGridHost.querySelector(`.heat-grid__cell[data-key="${focusKey}"]`);
        if (cell && typeof cell.focus === 'function') {
          try { cell.focus({ preventScroll: true }); } catch { /* ignore */ }
        }
      },
      ariaLabel: HEAT_ARIA
    });
  }

  function updateWeekPick(info) {
    if (!info) {
      weekPick.textContent = 'Select a cell to inspect a slot';
      weekPick.classList.remove('ac-weekgrid__pick--active');
      return;
    }
    weekPick.textContent = slotPickText(info);
    weekPick.classList.add('ac-weekgrid__pick--active');
  }

  /* ---------- breakdown plates ---------- */

  function setBreakdownNotes(msg) {
    for (const note of breakdownSection.querySelectorAll('[data-note-for]')) {
      note.textContent = msg || '';
    }
  }

  function clearBreakdownHosts() {
    for (const host of breakdownSection.querySelectorAll('[data-ac-panel]')) host.replaceChildren();
  }

  function renderBreakdown() {
    clearBreakdownHosts();
    if (state.dayLoading || (!state.currentDay && !state.dayError)) {
      setBreakdownNotes('Loading day breakdown…');
      return;
    }
    if (state.dayError) {
      setBreakdownNotes('Day breakdown is unavailable.');
      return;
    }
    if (wholeEmpty) {
      setBreakdownNotes('No recorded activity to break down yet.');
      return;
    }
    const day = state.currentDay;
    if (!day) { setBreakdownNotes(''); return; }
    const models = Array.isArray(day.models) ? day.models : [];
    const agents = Array.isArray(day.agents) ? day.agents : [];
    const projects = Array.isArray(day.projects) ? day.projects : [];
    const tools = Array.isArray(day.tools) ? day.tools : [];
    setBreakdownNotes('');
    const noteFor = (key, text) => {
      const el = breakdownSection.querySelector(`[data-note-for="${key}"]`);
      if (el) el.textContent = text;
    };
    noteFor('models', moreNote('model', models.length));
    noteFor('agents', moreNote('agent', agents.length));
    noteFor('projects', moreNote('project', projects.length));

    const modelsHost = breakdownSection.querySelector('[data-ac-panel="models"]');
    if (modelsHost) {
      Charts.barRows(modelsHost, {
        formatValue: (v) => UI.fmtTokens(v),
        emptyMessage: 'No model activity on this day',
        items: models.slice(0, LIST_LIMIT).map((m, i) => {
          const id = String((m && m.id) || 'unknown');
          const value = pos(m && m.tokens);
          const recs = pos(m && m.records);
          return {
            id, label: id, value,
            tone: TONE_CYCLE[i % TONE_CYCLE.length],
            meta: shareMeta(m && m.share, recs),
            title: `${id} · ${UI.fmtTokensFull(value)} tokens · ${UI.fmtInt(recs)} ${UI.pluralize(recs, 'response')}`
          };
        })
      });
    }

    const agentsHost = breakdownSection.querySelector('[data-ac-panel="agents"]');
    if (agentsHost) {
      Charts.barRows(agentsHost, {
        formatValue: (v) => UI.fmtTokens(v),
        emptyMessage: 'No agent activity on this day',
        items: agents.slice(0, LIST_LIMIT).map((g) => {
          const id = String((g && g.agent) || 'unknown');
          const value = pos(g && g.tokens);
          const recs = pos(g && g.records);
          return {
            id, label: id, value, tone: 'clay',
            meta: shareMeta(g && g.share, recs),
            title: `${id} · ${UI.fmtTokensFull(value)} tokens · ${UI.fmtInt(recs)} ${UI.pluralize(recs, 'response')}`
          };
        })
      });
    }

    const projectsHost = breakdownSection.querySelector('[data-ac-panel="projects"]');
    if (projectsHost) {
      Charts.barRows(projectsHost, {
        formatValue: (v) => UI.fmtTokens(v),
        emptyMessage: 'No project activity on this day',
        items: projects.slice(0, LIST_LIMIT).map((p) => {
          const label = String((p && (p.label || p.projectId)) || 'Unknown project');
          const id = String((p && p.projectId) || label);
          const value = pos(p && p.tokens);
          const recs = pos(p && p.records);
          return {
            id, label, value, tone: 'clay',
            meta: shareMeta(p && p.share, recs),
            title: `${label} · ${UI.fmtTokensFull(value)} tokens · ${UI.fmtInt(recs)} ${UI.pluralize(recs, 'response')}`
          };
        })
      });
    }

    const toolsHost = breakdownSection.querySelector('[data-ac-panel="tools"]');
    if (toolsHost) {
      Charts.barRows(toolsHost, {
        formatValue: (v) => `${UI.fmtInt(v)} ${UI.pluralize(v, 'call')}`,
        emptyMessage: 'No tool calls on this day',
        items: tools.slice(0, LIST_LIMIT).map((t) => {
          const name = String((t && t.name) || 'unknown');
          const calls = pos(t && t.calls);
          const recs = pos(t && t.records);
          const value = pos(t && t.tokens);
          return {
            id: name, label: name, value: calls, tone: 'clay-mid',
            meta: `${UI.fmtTokens(value)} tokens`,
            title: `${name} · ${UI.fmtInt(calls)} ${UI.pluralize(calls, 'call')} · ${UI.fmtTokensFull(value)} tokens across ${UI.fmtInt(recs)} ${UI.pluralize(recs, 'response')} that called it`
          };
        })
      });
    }
  }

  /* ---------- selected day detail ---------- */

  function detailSkeletonNode() {
    const wrap = document.createElement('div');
    wrap.className = 'ac-detail-loading';
    wrap.appendChild(UI.skeleton('detail'));
    return wrap;
  }

  function showDaySkeleton() {
    renderHoursSkeleton();
    detailHost.replaceChildren(detailSkeletonNode());
    renderBreakdown();
  }

  function renderDetail() {
    renderBreakdown();
    if (wholeEmpty) {
      detailHost.replaceChildren(UI.emptyState({
        icon: 'calendar',
        title: 'No activity yet',
        message: 'No LarpCode responses have been recorded in the ledger yet. Run a sync to pull assistant responses from your local LarpCode database; the calendar, daily breakdown, and sessions will fill in here.',
        actionLabel: 'Sync now',
        onAction: () => ctx.refresh({ sync: true })
      }));
      return;
    }
    if (state.dayError) {
      detailHost.replaceChildren(UI.errorState(state.dayError, () => { selectDay(state.selectedDate); }));
      return;
    }
    if (!state.currentDay) {
      detailHost.replaceChildren(detailSkeletonNode());
      return;
    }
    detailHost.replaceChildren(buildDayCard(state.currentDay, state.selectedDate, activity, ctx, (key) => { selectDay(key); }));
  }

  /* ---------- day loading ---------- */

  async function loadDay(dateKey) {
    const seq = ++state.daySeq;
    state.dayLoading = true;
    let data;
    try {
      data = await ctx.api(`/api/activity/day?date=${encodeURIComponent(dateKey)}`, { signal: ctx.signal });
    } catch (err) {
      if (!ctx.isCurrent() || seq !== state.daySeq) return;
      if (err && err.name === 'AbortError') return;
      state.dayLoading = false;
      state.dayError = err || new Error('Could not load this day.');
      state.currentDay = null;
      renderHours();
      renderDetail();
      return;
    }
    if (!ctx.isCurrent() || seq !== state.daySeq) return;
    state.dayLoading = false;
    state.dayError = null;
    state.currentDay = data && typeof data === 'object' ? data : null;
    renderHours();
    renderDetail();
  }

  async function selectDay(rawKey) {
    const key = normalizeKey(rawKey);
    if (!key) return;
    if (key === state.selectedDate && (state.dayLoading || (state.currentDay && !state.dayError))) return;
    state.selectedDate = key;
    state.selectedHour = null;
    state.hoverHour = null;
    state.dayError = null;
    state.dayLoading = true;
    syncUrl(key);
    syncExportLinks(key);
    markCalendarSelection(key);
    updateHoursTitle();
    showDaySkeleton();
    await loadDay(key);
  }

  /* ---------- assemble + first paint ---------- */

  if (!ctx.isCurrent()) return;

  root.replaceChildren();
  const status = typeof ctx.getStatus === 'function' ? ctx.getStatus() : null;
  if (status && status.source && status.source.readable === false && status.source.syncing !== true) root.appendChild(buildOfflineBanner(ctx));
  root.append(spread, hoursCard, lower, breakdownSection);

  const selected = state.selectedDate;
  ctx.setActions(buildTopbarExport(selected));
  if (!ctx.params || ctx.params.date !== selected) syncUrl(selected);
  ctx.onCleanup(() => {
    state.daySeq += 1;
    window.removeEventListener('resize', onCalendarResize);
  });

  renderCalendar();
  renderWeekGrid();
  updateWeekPick(null);
  updateHoursTitle();
  showDaySkeleton();

  await loadDay(selected);
}

/* LarpCode Usage — charts.js
   Vanilla ES module, zero imports. Every export appends its root to `container`
   (never clears it) and returns the root element. DOM is built only with
   createElement / createElementNS / textContent / setAttribute. */

const SVG_NS = 'http://www.w3.org/2000/svg';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const TONE_MAP = {
  clay: 'var(--clay-500)',
  'clay-light': 'var(--clay-200)',
  'clay-mid': 'var(--clay-400)',
  'clay-deep': 'var(--clay-700)',
  indigo: 'var(--indigo-400)',
  'indigo-soft': 'var(--indigo-400)',
  gold: 'var(--gold)',
  good: 'var(--good)',
  warn: 'var(--warn)',
  danger: 'var(--danger)',
  neutral: 'var(--faint)',
  ink: 'var(--ink)'
};

/* --------------------------------------------------------------------------
   Local helpers (no core.js import)
   -------------------------------------------------------------------------- */

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function dateToKey(date) {
  return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
}

function parseDateKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(key == null ? '' : key));
  if (!m) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function formatDateKey(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : dateToKey(value);
  if (typeof value === 'number' && Number.isFinite(value)) return dateToKey(new Date(value));
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value == null ? '' : value));
  return m ? m[1] + '-' + m[2] + '-' + m[3] : '';
}

function todayKey() {
  return dateToKey(new Date());
}

function addDaysKey(key, delta) {
  const d = parseDateKey(key);
  return dateToKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + Number(delta || 0)));
}

function addDaysDate(date, delta) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + Number(delta || 0));
}

function startOfWeekDate(date, weekStart) {
  const ws = weekStart === 0 ? 0 : 1;
  const shift = (date.getDay() - ws + 7) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - shift);
}

function diffDaysUTC(a, b) {
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ub - ua) / 86400000);
}

function compactTokens(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num === 0) return '0';
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  const one = (v) => {
    const r = Math.round(v * 10) / 10;
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
  };
  if (abs >= 1e12) return sign + one(abs / 1e12) + 'T';
  if (abs >= 1e9) return sign + one(abs / 1e9) + 'B';
  if (abs >= 1e6) return sign + one(abs / 1e6) + 'M';
  if (abs >= 1e3) return sign + one(abs / 1e3) + 'K';
  return sign + one(abs);
}

function groupInt(n) {
  const num = Number(n);
  return Number.isFinite(num) ? Math.round(num).toLocaleString('en-US') : '0';
}

const defaultFmt = compactTokens;

function toneColor(tone) {
  return TONE_MAP[tone] || TONE_MAP.clay;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function levelFor(value, max) {
  const v = Number(value);
  const m = Number(max);
  if (!Number.isFinite(v) || v <= 0 || !Number.isFinite(m) || m <= 0) return 0;
  const ratio = v / m;
  if (ratio >= 0.5) return 4;
  if (ratio >= 0.22) return 3;
  if (ratio >= 0.06) return 2;
  return 1;
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.setAttribute('class', cls);
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function svgEl(tag, attrs, cls, text) {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    const keys = Object.keys(attrs);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (attrs[k] !== undefined && attrs[k] !== null) node.setAttribute(k, String(attrs[k]));
    }
  }
  if (cls) node.setAttribute('class', cls);
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function mount(container, root) {
  if (container && typeof container.appendChild === 'function') container.appendChild(root);
  return root;
}

function pickEvenIndices(count, maxLabels) {
  const out = [];
  if (!(count > 0)) return out;
  if (count <= maxLabels) {
    for (let i = 0; i < count; i++) out.push(i);
    return out;
  }
  for (let i = 0; i < maxLabels; i++) {
    const idx = Math.round((i * (count - 1)) / (maxLabels - 1));
    if (out.indexOf(idx) === -1) out.push(idx);
  }
  return out;
}

/* Estimated rendered width of the widest x-axis label: 10px JetBrains Mono
   advances ~6.1px per character; 6.4px adds headroom so labels never touch. */
function columnLabelWidth(labels) {
  let maxLen = 1;
  for (let i = 0; i < labels.length; i++) {
    const len = String(labels[i] == null ? '' : labels[i]).length;
    if (len > maxLen) maxLen = len;
  }
  return Math.max(16, maxLen * 6.4);
}

/* Width-aware x-axis label thinning. `plotWidth` is the column-strip width in
   px; `labelWidth` is the estimated rendered width of the widest label. Picks
   the largest evenly spaced subset whose neighbouring labels keep at least
   12px of air and whose edge labels stay inside the strip (4px padding
   allowance): n=1..3 always keep every label, larger series thin evenly.
   plotWidth <= 0 (unmeasured / DOM stub) falls back to a safe even subset. */
function columnLabelIndices(count, plotWidth, labelWidth) {
  if (!(count > 0)) return [];
  if (count === 1) return [0];
  if (!(plotWidth > 0)) return pickEvenIndices(count, Math.min(count, 6));
  const labelW = Math.max(1, labelWidth);
  const needed = labelW + 12;
  /* Dense layout (slot < cap): pitch = (width + gap) / n, gap = 4px. */
  const pitch = (plotWidth + 4) / count;
  const kFit = Math.floor(plotWidth / needed);
  if (kFit >= count) {
    const all = [];
    for (let i = 0; i < count; i++) all.push(i);
    return all;
  }
  const kMax = Math.min(count, Math.max(2, kFit));
  const half = labelW / 2 - 4;
  const centerAt = (i) => (i + 0.5) * pitch - 2;
  let lo = 0;
  while (lo < count - 1 && centerAt(lo) < half) lo++;
  let hi = count - 1;
  while (hi > lo && centerAt(hi) > plotWidth - half) hi--;
  const span = hi - lo;
  for (let k = Math.min(count, kMax); k >= 2; k--) {
    if (span < k - 1) continue;
    const idx = [];
    for (let i = 0; i < k; i++) idx.push(lo + Math.round((i * span) / (k - 1)));
    let minStep = count;
    for (let i = 1; i < idx.length; i++) {
      const step = idx[i] - idx[i - 1];
      if (step < minStep) minStep = step;
    }
    if (idx.length >= count || minStep * pitch >= needed) return idx;
  }
  return [lo];
}

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function positive(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function normalizeAxis(list) {
  if (typeof list === 'number' && Number.isFinite(list)) {
    const out = [];
    const n = Math.max(0, Math.floor(list));
    for (let i = 0; i < n; i++) out.push({ key: String(i), label: String(i) });
    return out;
  }
  const arr = Array.isArray(list) ? list : [];
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i];
    if (item && typeof item === 'object') {
      const key = item.key !== undefined && item.key !== null ? String(item.key) : String(i);
      const label = item.label !== undefined && item.label !== null ? String(item.label) : key;
      out.push({ key, label });
    } else {
      const s = String(item);
      out.push({ key: s, label: s });
    }
  }
  return out;
}

function resolveFormatter(fn) {
  return typeof fn === 'function' ? fn : defaultFmt;
}

function safeFormat(fn, value) {
  try {
    const out = fn(value);
    return out === undefined || out === null ? '' : String(out);
  } catch (err) {
    return compactTokens(value);
  }
}

function shareLabel(share) {
  if (share === null || share === undefined || share === '') return '';
  if (typeof share === 'number' && Number.isFinite(share)) {
    const pct = share >= 0 && share <= 1 ? share * 100 : share;
    const rounded = Math.round(pct * 10) / 10;
    return (Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)) + '%';
  }
  return String(share);
}

/* --------------------------------------------------------------------------
   1. dotCalendar — day dot-matrix calendar
   -------------------------------------------------------------------------- */

export function dotCalendar(container, options = {}) {
  const opts = options || {};
  const weekStart = Number(opts.weekStart) === 0 ? 0 : 1;
  const maxRaw = Math.floor(Number(opts.maxWeeks));
  const maxWeeks = Number.isFinite(maxRaw) && maxRaw > 0 ? maxRaw : 53;
  const endKey = formatDateKey(opts.endDate) || todayKey();
  const selectedDate = opts.selectedDate !== undefined && opts.selectedDate !== null ? String(opts.selectedDate) : null;
  const onSelectDay = typeof opts.onSelectDay === 'function' ? opts.onSelectDay : null;
  const ariaLabel = opts.ariaLabel || 'Daily activity calendar';

  const byDate = new Map();
  const list = Array.isArray(opts.days) ? opts.days : [];
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    if (!entry || typeof entry !== 'object') continue;
    const key = formatDateKey(entry.date);
    if (!key) continue;
    byDate.set(key, { total: positive(entry.total), records: positive(entry.records) });
  }

  const endWeekStart = startOfWeekDate(parseDateKey(endKey), weekStart);

  let firstActiveKey = null;
  byDate.forEach((val, key) => {
    if (key > endKey) return;
    if (val.total > 0 || val.records > 0) {
      if (firstActiveKey === null || key < firstActiveKey) firstActiveKey = key;
    }
  });

  let zeroState = false;
  let weekCount = 1;
  let gridStart;
  if (firstActiveKey) {
    const firstWeekStart = startOfWeekDate(parseDateKey(firstActiveKey), weekStart);
    const spanWeeks = Math.floor(diffDaysUTC(firstWeekStart, endWeekStart) / 7) + 1;
    weekCount = Math.max(1, Math.min(maxWeeks, spanWeeks));
    gridStart = addDaysDate(endWeekStart, -7 * (weekCount - 1));
  } else {
    zeroState = true;
    weekCount = Math.max(1, Math.min(4, maxWeeks));
    gridStart = addDaysDate(endWeekStart, -7 * (weekCount - 1));
  }
  const gridStartKey = dateToKey(gridStart);

  let maxTotal = 0;
  byDate.forEach((val, key) => {
    if (key < gridStartKey || key > endKey) return;
    if (val.total > maxTotal) maxTotal = val.total;
  });

  const root = el('div', 'chart dot-cal');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', ariaLabel);

  const scroll = el('div', 'dot-cal__scroll');
  const inner = el('div', 'dot-cal__inner');

  const months = el('div', 'dot-cal__months');
  months.setAttribute('aria-hidden', 'true');
  let prevMonth = -1;
  for (let c = 0; c < weekCount; c++) {
    const wk = addDaysDate(gridStart, c * 7);
    const m = wk.getMonth();
    const show = c === 0 || m !== prevMonth;
    const span = el('span', 'dot-cal__month', show ? MONTHS[m] : '');
    prevMonth = m;
    months.appendChild(span);
  }

  const body = el('div', 'dot-cal__body');
  const weekdays = el('div', 'dot-cal__weekdays');
  weekdays.setAttribute('aria-hidden', 'true');
  const wd = weekStart === 1 ? ['Mon', '', 'Wed', '', 'Fri', '', ''] : ['Sun', '', 'Tue', '', 'Thu', '', ''];
  for (let r = 0; r < 7; r++) weekdays.appendChild(el('span', 'dot-cal__weekday', wd[r]));

  const grid = el('div', 'dot-cal__grid');
  for (let c = 0; c < weekCount; c++) {
    for (let r = 0; r < 7; r++) {
      const key = addDaysKey(gridStartKey, c * 7 + r);
      if (key > endKey) {
        const pad = el('div', 'dot-cal__cell');
        pad.setAttribute('data-level', '-1');
        pad.setAttribute('aria-hidden', 'true');
        grid.appendChild(pad);
        continue;
      }
      const info = byDate.get(key) || { total: 0, records: 0 };
      const level = levelFor(info.total, maxTotal);
      const d = parseDateKey(key);
      const label = WEEKDAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear() +
        ' · ' + compactTokens(info.total) + ' tokens · ' + groupInt(info.records) + ' responses';
      const isSelected = selectedDate !== null && selectedDate === key;
      const cell = onSelectDay ? el('button', isSelected ? 'dot-cal__cell is-selected' : 'dot-cal__cell')
        : el('div', isSelected ? 'dot-cal__cell is-selected' : 'dot-cal__cell');
      if (onSelectDay) cell.setAttribute('type', 'button');
      cell.style.setProperty('--i', String(Math.min(c + r, 36)));
      cell.setAttribute('data-level', String(level));
      cell.setAttribute('data-date', key);
      cell.setAttribute('title', label);
      cell.setAttribute('aria-label', label);
      if (onSelectDay) cell.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      if (onSelectDay) {
        cell.addEventListener('click', () => onSelectDay(key));
      }
      grid.appendChild(cell);
    }
  }

  body.appendChild(weekdays);
  body.appendChild(grid);
  if (zeroState) body.appendChild(el('div', 'dot-cal__empty', 'No activity recorded yet'));
  inner.appendChild(months);
  inner.appendChild(body);
  scroll.appendChild(inner);
  root.appendChild(scroll);
  return mount(container, root);
}

/* --------------------------------------------------------------------------
   2. hourDots — 24 hour-of-day cells
   -------------------------------------------------------------------------- */

export function hourDots(container, options = {}) {
  const opts = options || {};
  const onSelectHour = typeof opts.onSelectHour === 'function' ? opts.onSelectHour : null;
  const ariaLabel = opts.ariaLabel || 'Activity by hour of day';
  const selRaw = opts.selectedHour;
  const hasSel = selRaw !== null && selRaw !== undefined && selRaw !== '' && Number.isFinite(Number(selRaw));
  const selectedHour = hasSel ? Number(selRaw) : null;

  const totals = new Array(24).fill(0);
  const records = new Array(24).fill(0);
  const list = Array.isArray(opts.hours) ? opts.hours : [];
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    if (!entry || typeof entry !== 'object') continue;
    const hNum = entry.hour !== undefined && entry.hour !== null ? Number(entry.hour) : i;
    if (!Number.isFinite(hNum)) continue;
    const h = Math.floor(hNum);
    if (h < 0 || h > 23) continue;
    totals[h] = positive(entry.total);
    records[h] = positive(entry.records);
  }
  let maxTotal = 0;
  for (let h = 0; h < 24; h++) if (totals[h] > maxTotal) maxTotal = totals[h];

  const root = el('div', 'chart hour-dots-wrap');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', ariaLabel);

  const scroll = el('div', 'hour-dots__scroll');
  const grid = el('div', 'hour-dots');
  const labels = el('div', 'hour-dots__labels');
  labels.setAttribute('aria-hidden', 'true');

  for (let h = 0; h < 24; h++) {
    const level = levelFor(totals[h], maxTotal);
    const hh = pad2(h) + ':00';
    const label = hh + ' — ' + compactTokens(totals[h]) + ' tokens, ' + groupInt(records[h]) + ' responses';
    const isSelected = selectedHour !== null && selectedHour === h;
    const cell = onSelectHour ? el('button', isSelected ? 'hour-dots__cell is-selected' : 'hour-dots__cell')
      : el('div', isSelected ? 'hour-dots__cell is-selected' : 'hour-dots__cell');
    if (onSelectHour) cell.setAttribute('type', 'button');
    cell.style.setProperty('--i', String(Math.min(h, 36)));
    cell.setAttribute('data-level', String(level));
    cell.setAttribute('data-hour', String(h));
    cell.setAttribute('title', label);
    cell.setAttribute('aria-label', label);
    if (onSelectHour) cell.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    if (onSelectHour) cell.addEventListener('click', () => onSelectHour(h));
    grid.appendChild(cell);

    const mark = h % 3 === 0 ? pad2(h) : '';
    labels.appendChild(el('span', 'hour-dots__label', mark));
  }

  scroll.appendChild(grid);
  scroll.appendChild(labels);
  root.appendChild(scroll);
  return mount(container, root);
}

/* --------------------------------------------------------------------------
   3. heatGrid — generic rounded-square heat grid
   -------------------------------------------------------------------------- */

export function heatGrid(container, options = {}) {
  const opts = options || {};
  const rows = normalizeAxis(opts.rows);
  const cols = normalizeAxis(opts.cols);
  const onSelect = typeof opts.onSelect === 'function' ? opts.onSelect : null;
  const selectedKey = opts.selectedKey !== undefined && opts.selectedKey !== null ? String(opts.selectedKey) : null;
  const ariaLabel = opts.ariaLabel || 'Heat map';

  const rowIndex = new Map();
  for (let i = 0; i < rows.length; i++) rowIndex.set(rows[i].key, i);
  const colIndex = new Map();
  for (let i = 0; i < cols.length; i++) colIndex.set(cols[i].key, i);

  const cellMap = new Map();
  let maxValue = 0;
  const list = Array.isArray(opts.cells) ? opts.cells : [];
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (!c || typeof c !== 'object') continue;
    const ri = rowIndex.get(String(c.row));
    const ci = colIndex.get(String(c.col));
    if (ri === undefined || ci === undefined) continue;
    const value = positive(c.value);
    const records = positive(c.records);
    const fallbackKey = rows[ri].key + ':' + cols[ci].key;
    const key = c.key !== undefined && c.key !== null ? String(c.key) : fallbackKey;
    const title = typeof c.title === 'string' && c.title ? c.title : '';
    cellMap.set(ri + '|' + ci, { value, records, key, title });
    if (value > maxValue) maxValue = value;
  }

  const root = el('div', 'chart heat-grid-wrap');
  const scroll = el('div', 'heat-grid__scroll');
  const grid = el('div', 'heat-grid');
  const colCount = cols.length;
  grid.style.setProperty('grid-template-columns',
    colCount > 0 ? 'minmax(28px, auto) repeat(' + colCount + ', minmax(0, 1fr))' : 'auto');

  const corner = el('div', 'heat-grid__colhead heat-grid__corner');
  corner.setAttribute('aria-hidden', 'true');
  grid.appendChild(corner);

  const step = Math.max(1, Math.ceil(colCount / 8));
  for (let ci = 0; ci < colCount; ci++) {
    const show = ci === 0 || ci % step === 0;
    const head = el('div', 'heat-grid__colhead', show ? cols[ci].label : '');
    head.setAttribute('title', cols[ci].label);
    grid.appendChild(head);
  }

  for (let ri = 0; ri < rows.length; ri++) {
    const row = rows[ri];
    const rowLabel = el('div', 'heat-grid__rowlabel', row.label);
    rowLabel.setAttribute('title', row.label);
    grid.appendChild(rowLabel);
    for (let ci = 0; ci < colCount; ci++) {
      const col = cols[ci];
      const info = cellMap.get(ri + '|' + ci);
      const value = info ? info.value : 0;
      const records = info ? info.records : 0;
      const key = info ? info.key : row.key + ':' + col.key;
      const label = (info && info.title) || (row.label + ' ' + col.label + ' — ' + compactTokens(value) +
        ' tokens, ' + groupInt(records) + ' responses');
      const isSelected = selectedKey !== null && selectedKey === key;
      const cell = onSelect ? el('button', isSelected ? 'heat-grid__cell is-selected' : 'heat-grid__cell')
        : el('div', isSelected ? 'heat-grid__cell is-selected' : 'heat-grid__cell');
      if (onSelect) cell.setAttribute('type', 'button');
      cell.style.setProperty('--i', String(Math.min(ri + ci, 36)));
      cell.setAttribute('data-level', String(levelFor(value, maxValue)));
      cell.setAttribute('data-key', key);
      cell.setAttribute('data-row', row.key);
      cell.setAttribute('data-col', col.key);
      cell.setAttribute('title', label);
      cell.setAttribute('aria-label', label);
      if (onSelect) cell.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      if (onSelect) {
        cell.addEventListener('click', () => onSelect(key, {
          row: row.key, col: col.key, value, records
        }));
      }
      grid.appendChild(cell);
    }
  }

  scroll.appendChild(grid);
  root.appendChild(scroll);

  /* Less → More scale legend for the heat ramp (decorative: every cell
     already exposes its value via aria-label/title). */
  const legend = el('div', 'heat-grid__legend');
  legend.setAttribute('aria-hidden', 'true');
  legend.appendChild(el('span', 'heat-grid__legend-label', 'Less'));
  for (let l = 0; l <= 4; l++) {
    const swatch = el('span', 'heat-grid__swatch');
    swatch.setAttribute('data-level', String(l));
    legend.appendChild(swatch);
  }
  legend.appendChild(el('span', 'heat-grid__legend-label', 'More'));
  root.appendChild(legend);
  return mount(container, root);
}

/* --------------------------------------------------------------------------
   4. columnChart — vertical columns, optional stacked segments
   -------------------------------------------------------------------------- */

export function columnChart(container, options = {}) {
  const opts = options || {};
  const fmt = resolveFormatter(opts.formatValue);
  const onSelect = typeof opts.onSelect === 'function' ? opts.onSelect : null;
  const selectedKey = opts.selectedKey !== undefined && opts.selectedKey !== null ? String(opts.selectedKey) : null;
  const ariaLabel = opts.ariaLabel || 'Column chart';
  const heightNum = Number(opts.height);
  const height = Number.isFinite(heightNum) && heightNum > 0 ? heightNum : 180;

  const rawItems = Array.isArray(opts.items) ? opts.items : [];
  const items = [];
  for (let i = 0; i < rawItems.length; i++) {
    const it = rawItems[i];
    if (!it || typeof it !== 'object') continue;
    const key = it.key !== undefined && it.key !== null ? String(it.key) : String(i);
    const label = it.label !== undefined && it.label !== null ? String(it.label) : '';
    const value = positive(it.value);
    const segs = [];
    let segSum = 0;
    if (Array.isArray(it.segments)) {
      for (let s = 0; s < it.segments.length; s++) {
        const seg = it.segments[s];
        if (!seg || typeof seg !== 'object') continue;
        const sv = positive(seg.value);
        if (sv <= 0) continue;
        segs.push({ value: sv, tone: seg.tone || 'clay' });
        segSum += sv;
      }
    }
    const effective = Math.max(value, segSum);
    const shownValue = effective > 0 ? effective : value;
    const title = typeof it.title === 'string' && it.title
      ? it.title
      : label + ': ' + safeFormat(fmt, shownValue);
    items.push({ key, label, value: effective, segs, segSum, title, raw: it });
  }

  const root = el('div', 'chart col-chart');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', ariaLabel);

  if (items.length === 0) {
    root.appendChild(el('div', 'chart__empty', 'No data in this range'));
    return mount(container, root);
  }

  let max = 0;
  for (let i = 0; i < items.length; i++) if (items[i].value > max) max = items[i].value;

  const scroll = el('div', 'col-chart__scroll');
  const inner = el('div', 'col-chart__inner');
  inner.style.setProperty('--col-n', String(items.length));
  const plot = el('div', 'col-chart__plot');
  plot.style.setProperty('height', height + 'px');

  const labels = el('div', 'col-chart__labels');
  labels.setAttribute('aria-hidden', 'true');
  const labelSpans = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const isZero = item.value <= 0;
    const isSelected = selectedKey !== null && selectedKey === item.key;
    const cls = 'col-chart__bar' + (isZero ? ' col-chart__bar--zero' : '') + (isSelected ? ' is-selected' : '');
    const bar = onSelect ? el('button', cls) : el('div', cls);
    if (onSelect) bar.setAttribute('type', 'button');
    bar.style.setProperty('--i', String(Math.min(i, 36)));
    bar.setAttribute('title', item.title);
    bar.setAttribute('aria-label', item.title);
    bar.setAttribute('data-key', item.key);
    if (isZero) {
      bar.style.setProperty('height', '1px');
    } else {
      const pct = max > 0 ? Math.min(100, (item.value / max) * 100) : 0;
      bar.style.setProperty('height', round2(pct) + '%');
    }
    if (onSelect) bar.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    if (onSelect) bar.addEventListener('click', () => onSelect(item.key, item.raw));

    if (!isZero && item.segs.length > 0 && item.segSum > 0) {
      for (let s = item.segs.length - 1; s >= 0; s--) {
        const seg = item.segs[s];
        const segEl = el('span', 'col-chart__seg');
        segEl.setAttribute('aria-hidden', 'true');
        segEl.style.setProperty('height', round2((seg.value / item.segSum) * 100) + '%');
        segEl.style.setProperty('background', toneColor(seg.tone));
        bar.appendChild(segEl);
      }
    }
    plot.appendChild(bar);

    const lab = el('span', 'col-chart__label');
    lab.setAttribute('title', item.label);
    const labText = el('span', 'col-chart__label-text', item.label);
    lab.appendChild(labText);
    labels.appendChild(lab);
    labelSpans.push(labText);
  }

  /* Width-aware x-axis labels. Label cells share the bars' flex sizing (same
     gap, justify-content and max-width in charts.css) so every shown label
     sits centred under its bar; only the evenly spaced subset that keeps at
     least 12px of air between neighbouring labels stays visible, and it is
     re-evaluated whenever the chart strip resizes. */
  const labelTexts = items.map((it) => it.label);
  const labelWidth = columnLabelWidth(labelTexts);

  function applyColumnLabels(plotWidth) {
    const shownSet = new Set(columnLabelIndices(items.length, plotWidth, labelWidth));
    for (let i = 0; i < labelSpans.length; i++) {
      labelSpans[i].textContent = shownSet.has(i) ? labelTexts[i] : '';
    }
  }

  function columnStripWidth() {
    if (inner.clientWidth > 0) return inner.clientWidth;
    if (plot.clientWidth > 0) return plot.clientWidth;
    if (scroll.clientWidth > 0) return scroll.clientWidth;
    return 0;
  }

  function refreshColumnLabels() {
    applyColumnLabels(columnStripWidth());
  }

  inner.appendChild(plot);
  inner.appendChild(labels);
  scroll.appendChild(inner);
  root.appendChild(scroll);
  mount(container, root);
  refreshColumnLabels();
  if (typeof ResizeObserver === 'function') {
    try {
      const ro = new ResizeObserver(refreshColumnLabels);
      ro.observe(inner);
    } catch (err) { /* measurement is best-effort */ }
  } else if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('resize', refreshColumnLabels);
  }
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(refreshColumnLabels);
  }
  return root;
}

/* --------------------------------------------------------------------------
   5. stackedBar — horizontal composition bar + legend
   -------------------------------------------------------------------------- */

export function stackedBar(container, options = {}) {
  const opts = options || {};
  const fmt = resolveFormatter(opts.formatValue);
  const showLegend = opts.showLegend !== false;
  const ariaLabel = opts.ariaLabel || 'Composition';
  const hNum = Number(opts.height);
  const height = Number.isFinite(hNum) && hNum > 0 ? hNum : 12;

  const list = Array.isArray(opts.segments) ? opts.segments : [];
  const segs = [];
  let total = 0;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!s || typeof s !== 'object') continue;
    const value = positive(s.value);
    if (value <= 0) continue;
    const label = s.label !== undefined && s.label !== null ? String(s.label) : '';
    segs.push({ label, value, tone: s.tone || 'clay' });
    total += value;
  }

  const root = el('div', 'chart stacked-wrap');
  const bar = el('div', 'stacked');
  bar.style.setProperty('height', height + 'px');

  if (total <= 0) {
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', ariaLabel + ': no data');
    root.appendChild(bar);
    root.appendChild(el('div', 'chart__empty', 'No data yet'));
    return mount(container, root);
  }

  const parts = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const share = s.value / total;
    const pct = Math.round(share * 100);
    parts.push((s.label ? s.label + ' ' : '') + safeFormat(fmt, s.value) + ' (' + pct + '%)');
    const segEl = el('span', 'stacked__seg');
    segEl.setAttribute('aria-hidden', 'true');
    segEl.style.setProperty('--i', String(Math.min(i, 36)));
    segEl.style.setProperty('width', round2(share * 100) + '%');
    segEl.style.setProperty('background', toneColor(s.tone));
    bar.appendChild(segEl);
  }
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', ariaLabel + ': ' + parts.join(', '));
  root.appendChild(bar);

  if (showLegend) {
    const legend = el('div', 'legend stacked__legend');
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const share = s.value / total;
      const item = el('span', 'legend__item');
      const swatch = el('span', 'legend__swatch');
      swatch.setAttribute('aria-hidden', 'true');
      swatch.style.setProperty('background', toneColor(s.tone));
      item.appendChild(swatch);
      if (s.label) item.appendChild(el('span', 'legend__label', s.label));
      item.appendChild(el('span', 'legend__value', safeFormat(fmt, s.value)));
      item.appendChild(el('span', 'legend__pct', '(' + Math.round(share * 100) + '%)'));
      legend.appendChild(item);
    }
    root.appendChild(legend);
  }
  return mount(container, root);
}

/* --------------------------------------------------------------------------
   6. barRows — accessible horizontal bar rows
   -------------------------------------------------------------------------- */

export function barRows(container, options = {}) {
  const opts = options || {};
  const fmt = resolveFormatter(opts.formatValue);
  const emptyMessage = opts.emptyMessage !== undefined && opts.emptyMessage !== null && opts.emptyMessage !== ''
    ? String(opts.emptyMessage) : 'No data yet';

  const rawItems = Array.isArray(opts.items) ? opts.items : [];
  const items = [];
  for (let i = 0; i < rawItems.length; i++) {
    const it = rawItems[i];
    if (!it || typeof it !== 'object') continue;
    const value = positive(it.value);
    const label = it.label !== undefined && it.label !== null ? String(it.label) : '';
    const sublabel = it.sublabel !== undefined && it.sublabel !== null && it.sublabel !== '' ? String(it.sublabel) : '';
    const meta = it.meta !== undefined && it.meta !== null && it.meta !== '' ? String(it.meta) : '';
    const share = shareLabel(it.share);
    const valueText = safeFormat(fmt, value);
    const title = typeof it.title === 'string' && it.title
      ? it.title
      : label + ': ' + valueText + (share ? ' (' + share + ')' : '') + (meta ? ' · ' + meta : '');
    items.push({
      id: it.id !== undefined && it.id !== null ? String(it.id) : '',
      label, sublabel, meta, value, valueText, title,
      tone: it.tone || 'clay',
      onClick: typeof it.onClick === 'function' ? it.onClick : null,
      raw: it
    });
  }

  const root = el('div', 'chart bar-rows');
  if (items.length === 0) {
    root.appendChild(el('div', 'chart__empty', emptyMessage));
    return mount(container, root);
  }

  let max = NaN;
  if (opts.max !== null && opts.max !== undefined) {
    const m = Number(opts.max);
    if (Number.isFinite(m) && m >= 0) max = m;
  }
  if (!Number.isFinite(max)) {
    max = 0;
    for (let i = 0; i < items.length; i++) if (items[i].value > max) max = items[i].value;
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const row = item.onClick
      ? el('button', 'bar-row bar-row--button')
      : el('div', 'bar-row');
    if (item.onClick) row.setAttribute('type', 'button');
    if (item.id) row.setAttribute('data-id', item.id);
    row.setAttribute('title', item.title);

    const head = el('span', 'bar-row__head');
    head.appendChild(el('span', 'bar-row__label', item.label));
    if (item.sublabel) head.appendChild(el('span', 'bar-row__sub', item.sublabel));

    const track = el('span', 'bar-row__track');
    track.setAttribute('aria-hidden', 'true');
    const fill = el('span', 'bar-row__fill');
    fill.setAttribute('aria-hidden', 'true');
    fill.style.setProperty('--i', String(Math.min(i, 36)));
    const pct = item.value > 0 && max > 0 ? Math.min(100, Math.max(1.5, (item.value / max) * 100)) : 0;
    fill.style.setProperty('width', pct > 0 ? round2(pct) + '%' : '0%');
    if (pct <= 0) fill.style.setProperty('min-width', '0');
    fill.style.setProperty('background', toneColor(item.tone));
    track.appendChild(fill);

    const val = el('span', 'bar-row__value');
    val.appendChild(el('span', 'bar-row__num', item.valueText));
    if (item.meta) val.appendChild(el('span', 'bar-row__meta', item.meta));

    row.appendChild(head);
    row.appendChild(track);
    row.appendChild(val);

    if (item.onClick) {
      row.addEventListener('click', (event) => item.onClick(event, item.raw));
    }
    root.appendChild(row);
  }
  return mount(container, root);
}

/* --------------------------------------------------------------------------
   7. lineChart — multi-series SVG line chart
   -------------------------------------------------------------------------- */

export function lineChart(container, options = {}) {
  const opts = options || {};
  const fmt = resolveFormatter(opts.yFormat);
  const showArea = opts.showArea !== false;
  const ariaLabel = opts.ariaLabel || 'Line chart';
  const hNum = Number(opts.height);
  const H = Number.isFinite(hNum) && hNum > 0 ? hNum : 180;
  const W = 600;
  const padL = 44;
  const padR = 10;
  const padT = 12;
  const padB = 24;
  const plotW = Math.max(1, W - padL - padR);
  const plotH = Math.max(1, H - padT - padB);
  const baseY = padT + plotH;
  const xLabels = Array.isArray(opts.xLabels) ? opts.xLabels : [];

  const rawSeries = Array.isArray(opts.series) ? opts.series : [];
  const series = [];
  let count = 0;
  for (let i = 0; i < rawSeries.length; i++) {
    const s = rawSeries[i];
    if (!s || typeof s !== 'object' || !Array.isArray(s.points)) continue;
    const name = s.name !== undefined && s.name !== null ? String(s.name) : 'Series ' + (i + 1);
    const pts = [];
    for (let j = 0; j < s.points.length; j++) {
      const raw = s.points[j];
      if (raw === null || raw === undefined || raw === '') {
        pts.push(null);
      } else {
        const n = Number(raw);
        pts.push(Number.isFinite(n) ? n : null);
      }
    }
    if (pts.length > count) count = pts.length;
    series.push({ name, tone: s.tone || 'clay', pts });
  }

  const root = el('div', 'chart line-chart');
  if (series.length === 0 || count === 0) {
    root.appendChild(el('div', 'chart__empty', 'No data in this range'));
    return mount(container, root);
  }

  let maxVal = 0;
  for (let i = 0; i < series.length; i++) {
    const pts = series[i].pts;
    for (let j = 0; j < pts.length; j++) {
      if (pts[j] !== null && pts[j] > maxVal) maxVal = pts[j];
    }
  }
  const yMax = maxVal > 0 ? maxVal : 1;

  const xAt = (i) => count === 1 ? padL + plotW / 2 : padL + (i / (count - 1)) * plotW;
  const yAt = (v) => {
    const clamped = Math.min(1, Math.max(0, v / yMax));
    return padT + plotH * (1 - clamped);
  };

  const svg = svgEl('svg', {
    viewBox: '0 0 ' + W + ' ' + H,
    preserveAspectRatio: 'xMidYMid meet',
    role: 'img',
    'aria-label': ariaLabel
  }, 'line-chart__svg');
  svg.appendChild(svgEl('title', null, null, ariaLabel));

  // horizontal grid lines at 0, max/2, max + y labels
  const gridVals = [0, yMax / 2, yMax];
  for (let g = 0; g < gridVals.length; g++) {
    const gy = round2(yAt(gridVals[g]));
    svg.appendChild(svgEl('line', {
      x1: padL, x2: padL + plotW, y1: gy, y2: gy,
      class: 'line-chart__grid'
    }));
    svg.appendChild(svgEl('text', {
      x: padL - 8, y: gy, 'text-anchor': 'end', 'dominant-baseline': 'middle',
      class: 'line-chart__ylabel'
    }, null, safeFormat(fmt, gridVals[g])));
  }

  // x labels thinned to <= 6 incl. first and last
  const xShown = pickEvenIndices(count, 6);
  for (let k = 0; k < xShown.length; k++) {
    const idx = xShown[k];
    const txt = xLabels[idx] !== undefined && xLabels[idx] !== null ? String(xLabels[idx]) : '';
    if (!txt) continue;
    const anchor = count === 1 ? 'middle' : idx === 0 ? 'start' : idx === count - 1 ? 'end' : 'middle';
    svg.appendChild(svgEl('text', {
      x: round2(xAt(idx)), y: H - 7, 'text-anchor': anchor,
      class: 'line-chart__xlabel'
    }, null, txt));
  }

  // area for single series
  if (showArea && series.length === 1) {
    const s = series[0];
    const color = toneColor(s.tone);
    let run = [];
    const flushArea = () => {
      if (run.length >= 2) {
        let d = 'M' + round2(run[0].x) + ',' + baseY;
        for (let k = 0; k < run.length; k++) d += ' L' + round2(run[k].x) + ',' + round2(run[k].y);
        d += ' L' + round2(run[run.length - 1].x) + ',' + baseY + ' Z';
        svg.appendChild(svgEl('path', {
          d, fill: color, 'fill-opacity': '0.12', stroke: 'none',
          class: 'line-chart__area'
        }));
      }
      run = [];
    };
    for (let i = 0; i < count; i++) {
      const v = s.pts[i];
      if (v === null || v === undefined) { flushArea(); continue; }
      run.push({ x: xAt(i), y: yAt(v) });
    }
    flushArea();
  }

  // series lines (split on null gaps) and dots
  for (let si = 0; si < series.length; si++) {
    const s = series[si];
    const color = toneColor(s.tone);
    const runs = [];
    let current = [];
    for (let i = 0; i < count; i++) {
      const v = s.pts[i];
      if (v === null || v === undefined) {
        if (current.length) { runs.push(current); current = []; }
        continue;
      }
      current.push({ i, x: xAt(i), y: yAt(v), v });
    }
    if (current.length) runs.push(current);

    for (let r = 0; r < runs.length; r++) {
      const run = runs[r];
      if (run.length >= 2) {
        let d = 'M' + round2(run[0].x) + ',' + round2(run[0].y);
        for (let k = 1; k < run.length; k++) d += ' L' + round2(run[k].x) + ',' + round2(run[k].y);
        svg.appendChild(svgEl('path', {
          d, fill: 'none', stroke: color, 'stroke-width': 2,
          'stroke-linecap': 'round', 'stroke-linejoin': 'round',
          class: 'line-chart__line', 'data-series': s.name
        }));
      }
    }

    if (count <= 40) {
      for (let r = 0; r < runs.length; r++) {
        for (let k = 0; k < runs[r].length; k++) {
          const p = runs[r][k];
          const xl = xLabels[p.i] !== undefined && xLabels[p.i] !== null && xLabels[p.i] !== ''
            ? String(xLabels[p.i]) : '';
          const tip = s.name + (xl ? ' · ' + xl : '') + ': ' + safeFormat(fmt, p.v);
          const dot = svgEl('circle', {
            cx: round2(p.x), cy: round2(p.y), r: 3,
            fill: 'var(--sheet)', stroke: color, 'stroke-width': 2,
            class: 'line-chart__dot'
          });
          dot.appendChild(svgEl('title', null, null, tip));
          svg.appendChild(dot);
        }
      }
    }
  }

  root.appendChild(svg);

  if (series.length > 1) {
    const legend = el('div', 'legend line-chart__legend');
    for (let i = 0; i < series.length; i++) {
      const item = el('span', 'legend__item');
      const swatch = el('span', 'legend__swatch');
      swatch.setAttribute('aria-hidden', 'true');
      swatch.style.setProperty('background', toneColor(series[i].tone));
      item.appendChild(swatch);
      item.appendChild(el('span', 'legend__label', series[i].name));
      legend.appendChild(item);
    }
    root.appendChild(legend);
  }
  return mount(container, root);
}

/* --------------------------------------------------------------------------
   8. sparkline — tiny inline trend line
   -------------------------------------------------------------------------- */

export function sparkline(container, options = {}) {
  const opts = options || {};
  const tone = toneColor(opts.tone);
  const ariaLabel = opts.ariaLabel || 'Trend';
  const wNum = Number(opts.width);
  const hNum = Number(opts.height);
  const w = Number.isFinite(wNum) && wNum > 0 ? wNum : 120;
  const h = Number.isFinite(hNum) && hNum > 0 ? hNum : 32;
  const raw = Array.isArray(opts.values) ? opts.values : [];

  const vals = [];
  let valid = 0;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i];
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') {
      vals.push(null);
      continue;
    }
    const n = Number(v);
    if (Number.isFinite(n)) {
      vals.push(n);
      valid++;
      if (n < min) min = n;
      if (n > max) max = n;
    } else {
      vals.push(null);
    }
  }

  if (valid === 0) {
    const empty = el('span', 'chart__empty sparkline sparkline--empty', '—');
    return mount(container, empty);
  }

  const pad = 2;
  const innerW = Math.max(1, w - pad * 2);
  const innerH = Math.max(1, h - pad * 2);
  const midY = h / 2;
  const flat = max === min;
  const n = vals.length;
  const xAt = (i) => n <= 1 ? w / 2 : pad + (i / (n - 1)) * innerW;
  const yAt = (v) => flat ? midY : pad + (1 - (v - min) / (max - min)) * innerH;

  const root = el('span', 'chart sparkline');
  const svg = svgEl('svg', {
    viewBox: '0 0 ' + w + ' ' + h,
    width: w, height: h, role: 'img', 'aria-label': ariaLabel
  }, 'sparkline__svg');
  svg.appendChild(svgEl('title', null, null, ariaLabel));
  const bottom = h - 1;

  // runs of consecutive finite points
  const runs = [];
  let cur = [];
  for (let i = 0; i < n; i++) {
    if (vals[i] === null) {
      if (cur.length) { runs.push(cur); cur = []; }
      continue;
    }
    cur.push({ i, x: n <= 1 ? pad : xAt(i), y: yAt(vals[i]) });
  }
  if (cur.length) runs.push(cur);

  // flat single-value series: draw a level line across the width
  const drawRuns = [];
  if (n <= 1 || (flat && runs.length <= 1 && runs.length > 0 && runs[0].length === 1)) {
    drawRuns.push([{ x: pad, y: flat ? midY : yAt(vals.find((v) => v !== null)) }, { x: w - pad, y: flat ? midY : yAt(vals.find((v) => v !== null)) }]);
  } else {
    for (let r = 0; r < runs.length; r++) {
      if (runs[r].length === 1) {
        // isolated point: tiny horizontal tick so round caps render a dot
        const p = runs[r][0];
        drawRuns.push([{ x: Math.max(pad, p.x - 0.6), y: p.y }, { x: Math.min(w - pad, p.x + 0.6), y: p.y }]);
      } else {
        drawRuns.push(runs[r]);
      }
    }
  }

  for (let r = 0; r < drawRuns.length; r++) {
    const run = drawRuns[r];
    let pts = '';
    let d = '';
    for (let k = 0; k < run.length; k++) {
      const px = round2(run[k].x);
      const py = round2(run[k].y);
      pts += (k ? ' ' : '') + px + ',' + py;
      d += (k ? ' L' : 'M') + px + ',' + py;
    }
    const areaD = d + ' L' + round2(run[run.length - 1].x) + ',' + bottom + ' L' + round2(run[0].x) + ',' + bottom + ' Z';
    svg.appendChild(svgEl('path', { d: areaD, fill: tone, 'fill-opacity': '0.12', stroke: 'none', class: 'sparkline__area' }));
    svg.appendChild(svgEl('polyline', {
      points: pts, fill: 'none', stroke: tone, 'stroke-width': 1.6,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'sparkline__line'
    }));
  }

  root.appendChild(svg);
  return mount(container, root);
}

// LarpCode Usage — core runtime. Single entry module; imports only the icon renderer.
import { icon as iconSvg } from './icons.js';

export const VERSION = '1.0.0';
const APP_TITLE = 'LarpCode Usage';

export const PAGES = [
  { id: 'overview', label: 'Overview',    title: 'Overview',      subtitle: 'Your LarpCode token ledger at a glance',            icon: 'overview' },
  { id: 'usage',    label: 'Usage',       title: 'Usage',         subtitle: 'Session and weekly windows, pace, and what drives them', icon: 'usage' },
  { id: 'activity', label: 'Activity',    title: 'Activity',      subtitle: 'When you code with LarpCode — by day and by hour',    icon: 'activity' },
  { id: 'sessions', label: 'Sessions',    title: 'Sessions',      subtitle: 'Every root session and subagent, with turn timelines', icon: 'sessions' },
  { id: 'models',   label: 'Models',      title: 'Models',        subtitle: 'Which models and variants carry your usage',          icon: 'models' },
  { id: 'tools',    label: 'Tools',       title: 'Agents & Tools',subtitle: 'Agents, tool calls, skills, and MCP tool usage',      icon: 'tools' },
  { id: 'records',  label: 'Records',     title: 'Records',       subtitle: 'Every assistant response in the ledger, one by one',  icon: 'records' },
  { id: 'settings', label: 'Settings',    title: 'Settings',      subtitle: 'Data source, local watch limits, weekly reset, and appearance', icon: 'settings' }
];

const PAGE_MAP = new Map(PAGES.map((p) => [p.id, p]));
const RANGES = ['all', '30d', '7d', 'today'];
const RANGE_KEY = 'lcu.range';
const DEFAULT_SETTINGS = Object.freeze({
  dataSourcePath: '',
  budgets: { sessionTokens: 250000000, weeklyTokens: 1000000000, dailyTokens: 0 },
  weeklyResetDay: 1,
  weeklyResetHour: 0,
  theme: 'light',
  refreshSeconds: 20
});

function cloneDefaultSettings() {
  return { ...DEFAULT_SETTINGS, budgets: { ...DEFAULT_SETTINGS.budgets } };
}

function normalizeSettings(raw) {
  const base = cloneDefaultSettings();
  if (!raw || typeof raw !== 'object') return base;
  const out = { ...base, ...raw, budgets: { ...base.budgets, ...(raw.budgets && typeof raw.budgets === 'object' ? raw.budgets : {}) } };
  if (!['light', 'dark', 'system'].includes(out.theme)) out.theme = base.theme;
  return out;
}

function readStoredRange() {
  try {
    const v = localStorage.getItem(RANGE_KEY);
    return RANGES.includes(v) ? v : 'all';
  } catch {
    return 'all';
  }
}

const state = {
  status: null,
  route: null,
  params: {},
  range: readStoredRange(),
  previewTheme: null,
  pendingUpdate: false,
  syncing: false,
  drawerOpen: false,
  booted: false,
  statusError: null
};

/* ------------------------------------------------------------------ */
/* Formatters                                                          */
/* ------------------------------------------------------------------ */

const NF_INT = new Intl.NumberFormat('en-US');
const NF_COST = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DTF = {
  date: new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
  short: new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }),
  weekdayShort: new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
  shortYear: new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
  weekdayShortYear: new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
  time: new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
};

function isNum(v) {
  return v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
}

function trimZero(s) {
  return String(s).replace(/\.0$/, '');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function fmtTokens(n) {
  if (!isNum(n)) return '—';
  const num = Number(n);
  const neg = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  if (abs < 1000) {
    const r = Math.round(abs);
    return neg + (r >= 1000 ? '1K' : String(r));
  }
  const units = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (let i = 0; i < units.length; i++) {
    const [base, suffix] = units[i];
    if (abs >= base) {
      let val = Math.round((abs / base) * 10) / 10;
      if (val >= 1000 && i > 0) {
        const [pBase, pSuffix] = units[i - 1];
        return neg + trimZero((Math.round((abs / pBase) * 10) / 10).toFixed(1)) + pSuffix;
      }
      return neg + trimZero(val.toFixed(1)) + suffix;
    }
  }
  return neg + String(Math.round(abs));
}

export function fmtTokensFull(n) {
  if (!isNum(n)) return '—';
  const r = Math.round(Number(n));
  return NF_INT.format(Object.is(r, -0) ? 0 : r);
}

export const fmtFull = fmtTokensFull;
export const fmtInt = fmtTokensFull;
export const fmtNumber = fmtTokensFull;

export function fmtCost(n) {
  if (!isNum(n)) return '—';
  const num = Number(n);
  const abs = Math.abs(num);
  const neg = num < 0 ? '-' : '';
  if (abs === 0) return '$0.00';
  if (abs < 0.01) return abs > 0 ? `${neg}<$0.01` : '$0.00';
  return `${neg}$${NF_COST.format(abs)}`;
}

export function fmtPct(x, digits = 0) {
  if (!isNum(x)) return '—';
  let d = Number.isFinite(Number(digits)) ? Math.trunc(Number(digits)) : 0;
  d = Math.min(6, Math.max(0, d));
  const val = Number(x);
  const rounded = Number(val.toFixed(d));
  return `${rounded === 0 ? 0 : rounded.toFixed(d)}%`;
}

export function fmtMs(ms) {
  if (!isNum(ms)) return '—';
  const v = Number(ms);
  if (v < 0) return '—';
  if (v < 1000) return `${Math.round(v)} ms`;
  if (v < 60000) return `${trimZero((v / 1000).toFixed(1))} s`;
  const totalSec = Math.floor(v / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${pad2(m)}m ${pad2(s)}s`;
  return `${m}m ${pad2(s)}s`;
}

export function fmtDuration(ms) {
  if (!isNum(ms)) return '—';
  const v = Number(ms);
  if (v < 0) return '—';
  const totalSec = Math.floor(v / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const totalMin = Math.floor(totalSec / 60);
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function isoDate(dateObjOrMs) {
  let d;
  if (dateObjOrMs == null) d = new Date();
  else if (dateObjOrMs instanceof Date) d = dateObjOrMs;
  else d = new Date(dateObjOrMs);
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function todayKey() {
  return isoDate(new Date());
}

export function parseDateKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key ?? '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, mo - 1, d, 0, 0, 0, 0);
  if (y < 100) dt.setFullYear(y);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return dt;
}

export function addDaysKey(key, delta) {
  const dt = parseDateKey(key);
  if (!dt) return '';
  const n = isNum(delta) ? Math.trunc(Number(delta)) : 0;
  const next = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + n, 12, 0, 0, 0);
  return isoDate(next);
}

export function formatDateKey(key, { weekday = false, year = false } = {}) {
  const dt = parseDateKey(key);
  if (!dt) return '—';
  const fmt = weekday ? (year ? DTF.weekdayShortYear : DTF.weekdayShort) : (year ? DTF.shortYear : DTF.short);
  return fmt.format(dt);
}

function toDate(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'string') {
    const s = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return parseDateKey(s);
    if (/^\d+$/.test(s)) return toDate(Number(s));
    const t = Date.parse(s);
    return Number.isNaN(t) ? null : new Date(t);
  }
  return null;
}

export function fmtDate(ms) {
  const d = toDate(ms);
  return d ? DTF.date.format(d) : '—';
}

export function fmtDateShort(msOrKey) {
  if (typeof msOrKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(msOrKey.trim())) {
    return formatDateKey(msOrKey.trim());
  }
  const d = toDate(msOrKey);
  return d ? DTF.short.format(d) : '—';
}

export function fmtTime(ms) {
  const d = toDate(ms);
  return d ? DTF.time.format(d) : '—';
}

export function fmtDateTime(ms) {
  const d = toDate(ms);
  return d ? `${DTF.short.format(d)}, ${DTF.time.format(d)}` : '—';
}

export function fmtRelative(ms, now = Date.now()) {
  if (!isNum(ms)) return '—';
  const t = Number(ms);
  const base = isNum(now) ? Number(now) : Date.now();
  const diff = base - t;
  const future = diff < 0;
  const abs = Math.abs(diff);
  const MIN = 60000, HOUR = 3600000, DAY = 86400000;
  let out;
  if (abs < MIN) {
    if (future) out = `in ${Math.max(1, Math.ceil(abs / 1000))}s`;
    else return 'just now';
  } else if (abs < HOUR) {
    out = `${Math.floor(abs / MIN)}m`;
  } else if (abs < DAY) {
    out = `${Math.floor(abs / HOUR)}h`;
  } else if (abs < 30 * DAY) {
    out = `${Math.floor(abs / DAY)}d`;
  } else {
    const d = new Date(t);
    out = Number.isNaN(d.getTime()) ? '—' : DTF.date.format(d);
  }
  return future ? `in ${out}` : `${out} ago`;
}

export function fmtCountdown(ms) {
  if (!isNum(ms)) return '—';
  const v = Number(ms);
  if (v <= 0) return 'now';
  const totalSec = Math.ceil(v / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const totalMin = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (totalMin < 60) return `${totalMin}m ${pad2(sec)}s`;
  const totalHr = Math.floor(totalMin / 60);
  const min = totalMin % 60;
  if (totalHr < 24) return `${totalHr}h ${pad2(min)}m`;
  const days = Math.floor(totalHr / 24);
  const hrs = totalHr % 24;
  return `${days}d ${pad2(hrs)}h`;
}

export function pluralize(n, one, many) {
  const count = isNum(n) ? Math.abs(Number(n)) : 0;
  const single = String(one ?? '');
  if (count === 1) return single;
  if (many !== undefined && many !== null) return String(many);
  return `${single}s`;
}

export const fmt = Object.freeze({
  tokens: fmtTokens,
  tokensFull: fmtTokensFull,
  full: fmtFull,
  int: fmtInt,
  number: fmtNumber,
  cost: fmtCost,
  pct: fmtPct,
  ms: fmtMs,
  duration: fmtDuration,
  date: fmtDate,
  dateShort: fmtDateShort,
  time: fmtTime,
  dateTime: fmtDateTime,
  relative: fmtRelative,
  countdown: fmtCountdown,
  pluralize,
  isoDate,
  todayKey,
  parseDateKey,
  addDaysKey,
  formatDateKey
});

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function icon(name, size = 18, cls = '') {
  return iconSvg(name, size, cls);
}

export function badge(text, tone = 'neutral') {
  const t = ['neutral', 'clay', 'indigo', 'good', 'warn', 'danger'].includes(tone) ? tone : 'neutral';
  return `<span class="badge badge--${t}">${esc(text)}</span>`;
}

export function splitTokenMix(tokens) {
  const t = tokens && typeof tokens === 'object' ? tokens : {};
  const v = (k) => (isNum(t[k]) ? Math.max(0, Number(t[k])) : 0);
  return [
    { key: 'input', label: 'Input', value: v('input'), tone: 'clay' },
    { key: 'output', label: 'Output', value: v('output'), tone: 'clay-deep' },
    { key: 'reasoning', label: 'Reasoning', value: v('reasoning'), tone: 'indigo-soft' },
    { key: 'cacheRead', label: 'Cache read', value: v('cacheRead'), tone: 'clay-light' },
    { key: 'cacheWrite', label: 'Cache write', value: v('cacheWrite'), tone: 'neutral' }
  ];
}

export function clamp(n, min, max) {
  const num = Number(n);
  const lo = Number(min);
  const hi = Number(max);
  if (!Number.isFinite(num)) return lo;
  return Math.min(Math.max(num, lo), hi);
}

export function withParams(path, params) {
  const base = String(path ?? '');
  if (!params || typeof params !== 'object') return base;
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === '') continue;
    usp.append(k, String(v));
  }
  const qs = usp.toString();
  if (!qs) return base;
  return `${base}${base.includes('?') ? '&' : '?'}${qs}`;
}

export function downloadUrl(path, params) {
  let p = String(path ?? '');
  if (!p.startsWith('/')) p = `/${p}`;
  return withParams(p, params);
}

export class ApiError extends Error {
  constructor(message, status = 0, code = 'error') {
    super(String(message || 'Request failed.'));
    this.name = 'ApiError';
    this.status = Number(status) || 0;
    this.code = String(code || 'error');
  }
}

export async function api(path, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const method = String(opts.method || 'GET').toUpperCase();
  const headers = new Headers(opts.headers || undefined);
  if (!headers.has('Accept')) headers.set('Accept', 'application/json');
  let body;
  if (opts.body !== undefined && opts.body !== null) {
    const b = opts.body;
    const isRaw = typeof b === 'string' || (typeof FormData !== 'undefined' && b instanceof FormData) ||
      (typeof URLSearchParams !== 'undefined' && b instanceof URLSearchParams) ||
      (typeof Blob !== 'undefined' && b instanceof Blob) ||
      (typeof ArrayBuffer !== 'undefined' && (b instanceof ArrayBuffer || ArrayBuffer.isView(b)));
    if (isRaw) {
      body = b;
    } else {
      body = JSON.stringify(b);
      if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    }
  }
  let res;
  try {
    res = await fetch(String(path), { method, headers, body, signal: opts.signal, credentials: 'same-origin', cache: 'no-store' });
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    throw new ApiError('Cannot reach the local LarpCode Usage server.', 0, 'network');
  }
  let text = '';
  try {
    text = await res.text();
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    throw new ApiError('Cannot reach the local LarpCode Usage server.', 0, 'network');
  }
  let data = null;
  let parseFailed = false;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      parseFailed = true;
    }
  }
  if (!res.ok) {
    const info = data && typeof data === 'object' && data.error && typeof data.error === 'object' ? data.error : null;
    const fallbackCode = res.status === 404 ? 'not_found' : res.status >= 500 ? 'internal' : 'bad_request';
    const message = info && typeof info.message === 'string' && info.message.trim()
      ? info.message
      : `Request failed with status ${res.status}.`;
    const code = info && typeof info.code === 'string' && info.code ? info.code : fallbackCode;
    throw new ApiError(message, res.status, code);
  }
  if (!text) return null;
  if (parseFailed) throw new ApiError('The local server returned an invalid response.', res.status, 'invalid_response');
  return data;
}

export async function getJSON(path, params, signal) {
  return api(withParams(path, params), { signal });
}

/* ------------------------------------------------------------------ */
/* DOM helpers, toast, builders                                        */
/* ------------------------------------------------------------------ */

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = String(v);
    else if (k === 'text') node.textContent = String(v);
    else if (k === 'html') node.innerHTML = String(v); // static/trusted markup only
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, String(v));
  }
  appendAll(node, children);
  return node;
}

function appendAll(parent, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) appendAll(parent, child);
    else if (child instanceof Node) parent.appendChild(child);
    else parent.appendChild(document.createTextNode(String(child)));
  }
}

export function toast(message, tone = 'neutral') {
  const host = document.getElementById('toasts');
  if (!host) return;
  const t = ['neutral', 'good', 'warn', 'danger'].includes(tone) ? tone : 'neutral';
  const iconName = t === 'good' ? 'check' : t === 'warn' || t === 'danger' ? 'alert' : 'info';
  while (host.children.length >= 4) host.firstElementChild.remove();
  const node = el('div', { class: `toast toast--${t}` },
    el('span', { class: 'toast__icon', html: iconSvg(iconName, 16) }),
    el('span', { class: 'toast__msg', text: String(message ?? '') })
  );
  host.appendChild(node);
  const timer = setTimeout(() => {
    node.classList.add('is-leaving');
    setTimeout(() => { if (node.isConnected) node.remove(); }, 200);
  }, 3600);
  node.addEventListener('click', () => {
    clearTimeout(timer);
    node.classList.add('is-leaving');
    setTimeout(() => { if (node.isConnected) node.remove(); }, 200);
  });
}

function skelBlock(className, style) {
  const node = document.createElement('div');
  node.className = `skeleton ${className || 'skeleton--block'}`.trim();
  if (style) Object.assign(node.style, style);
  return node;
}

export function skeleton(kind = 'cards') {
  const wrap = document.createElement('div');
  wrap.className = 'skeleton-wrap';
  wrap.setAttribute('aria-hidden', 'true');
  wrap.style.display = 'grid';
  wrap.style.gap = '16px';
  wrap.style.width = '100%';
  wrap.style.maxWidth = '1480px';
  wrap.style.margin = '0 auto';

  const grid = (cols, gap = '16px') => {
    const g = document.createElement('div');
    g.style.display = 'grid';
    g.style.gridTemplateColumns = cols;
    g.style.gap = gap;
    return g;
  };
  const stack = (gap = '10px') => {
    const s = document.createElement('div');
    s.style.display = 'grid';
    s.style.gap = gap;
    return s;
  };
  const rows = (count, height = '36px') => {
    const s = stack('8px');
    for (let i = 0; i < count; i++) s.appendChild(skelBlock('skeleton--block', { height }));
    return s;
  };

  switch (kind) {
    case 'dashboard': {
      const hero = grid('minmax(0, 1.6fr) minmax(260px, 1fr)', '20px');
      hero.appendChild(skelBlock('skeleton--block', { height: '300px' }));
      const side = stack('16px');
      side.appendChild(skelBlock('skeleton--block', { height: '150px' }));
      side.appendChild(skelBlock('skeleton--block', { height: '134px' }));
      hero.appendChild(side);
      wrap.appendChild(hero);
      const tiles = grid('repeat(auto-fit, minmax(150px, 1fr))', '12px');
      for (let i = 0; i < 4; i++) tiles.appendChild(skelBlock('skeleton--block', { height: '78px' }));
      wrap.appendChild(tiles);
      wrap.appendChild(rows(6));
      break;
    }
    case 'table': {
      wrap.appendChild(skelBlock('skeleton--block', { height: '38px' }));
      wrap.appendChild(rows(8, '34px'));
      break;
    }
    case 'detail': {
      wrap.appendChild(skelBlock('skeleton--title'));
      const tiles = grid('repeat(auto-fit, minmax(150px, 1fr))', '12px');
      for (let i = 0; i < 4; i++) tiles.appendChild(skelBlock('skeleton--block', { height: '78px' }));
      wrap.appendChild(tiles);
      wrap.appendChild(rows(6, '40px'));
      break;
    }
    case 'calendar': {
      wrap.appendChild(skelBlock('skeleton--block', { height: '260px' }));
      break;
    }
    case 'cards':
    default: {
      const tiles = grid('repeat(auto-fit, minmax(190px, 1fr))', '12px');
      for (let i = 0; i < 4; i++) tiles.appendChild(skelBlock('skeleton--block', { height: '88px' }));
      wrap.appendChild(tiles);
      break;
    }
  }
  return wrap;
}

export function emptyState({ icon: iconName = 'info', title = '', message = '', actionLabel = '', onAction = null } = {}) {
  const root = el('div', { class: 'empty' });
  root.appendChild(el('div', { class: 'empty__icon', html: iconSvg(iconName, 22) }));
  if (title) root.appendChild(el('p', { class: 'empty__title', text: String(title) }));
  if (message) root.appendChild(el('p', { class: 'empty__msg', text: String(message) }));
  if (actionLabel) {
    root.appendChild(el('button', {
      class: 'btn btn--primary', type: 'button', text: String(actionLabel),
      onclick: () => { if (typeof onAction === 'function') { try { onAction(); } catch { /* page handler */ } } }
    }));
  }
  return root;
}

export function errorState(err, onRetry) {
  const msg = err && typeof err === 'object' && typeof err.message === 'string' && err.message.trim()
    ? err.message
    : 'Something went wrong while loading this view.';
  const root = el('div', { class: 'error-state', role: 'alert' });
  root.appendChild(el('div', { class: 'empty__icon', html: iconSvg('alert', 22) }));
  root.appendChild(el('p', { class: 'empty__title', text: 'Couldn\u2019t load this view' }));
  root.appendChild(el('p', { class: 'empty__msg', text: msg }));
  root.appendChild(el('button', {
    class: 'btn btn--primary', type: 'button', text: 'Retry',
    onclick: () => {
      try {
        if (typeof onRetry === 'function') onRetry();
        else refresh();
      } catch { /* page handler */ }
    }
  }));
  return root;
}

export function segmented({ options = [], value, onChange, ariaLabel = '' } = {}) {
  const root = el('div', { class: 'seg', role: 'group', 'aria-label': ariaLabel || null });
  const buttons = [];
  for (const opt of Array.isArray(options) ? options : []) {
    const v = opt && opt.value !== undefined ? opt.value : '';
    const btn = el('button', {
      class: 'seg__btn', type: 'button', 'aria-pressed': String(v === value),
      title: opt && opt.title ? String(opt.title) : null, text: String(opt && opt.label !== undefined ? opt.label : v)
    });
    btn.addEventListener('click', () => {
      for (const b of buttons) b.setAttribute('aria-pressed', String(b === btn));
      if (typeof onChange === 'function') {
        try { onChange(v); } catch { /* page handler */ }
      }
    });
    buttons.push(btn);
    root.appendChild(btn);
  }
  return root;
}

export function rangeSegment(ctx, options) {
  const opts = Array.isArray(options) && options.length ? options : [
    { value: 'all', label: 'All time' },
    { value: '30d', label: '30 days' },
    { value: '7d', label: '7 days' },
    { value: 'today', label: 'Today' }
  ];
  return segmented({
    options: opts,
    value: typeof ctx.getRange === 'function' ? ctx.getRange() : getRange(),
    ariaLabel: 'Time range',
    onChange: (v) => { if (ctx && typeof ctx.setRange === 'function') ctx.setRange(v); }
  });
}

export async function copyText(text) {
  const str = String(text ?? '');
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(str);
      return true;
    }
  } catch { /* fall through to the textarea fallback */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    const prev = document.activeElement;
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, str.length);
    const ok = document.execCommand('copy');
    ta.remove();
    if (prev && typeof prev.focus === 'function' && prev.isConnected) {
      try { prev.focus({ preventScroll: true }); } catch { /* ignore */ }
    }
    return !!ok;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Runtime state, routing, shell, drawer, theme, auto-refresh          */
/* ------------------------------------------------------------------ */

const THEME_KEY = 'lcu.theme';
const VALID_THEMES = ['light', 'dark', 'system'];
const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const dom = { rail: null, topbar: null, view: null, statusbar: null, drawerRoot: null, toasts: null };

let renderToken = 0;
let pageAbort = null;
let cleanups = [];
let actionSlotEl = null;
let statusSeq = 0;
let autoRefreshTimer = null;
let autoRefreshInFlight = false;
let drawerReturnFocus = null;
let drawerOnClose = null;
let drawerKeyHandler = null;
let bootPromise = null;

const darkMql = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;

function byId(id) {
  return typeof document === 'undefined' ? null : document.getElementById(id);
}

/* ------------------------------------------------------------------ */
/* Hash routing                                                        */
/* ------------------------------------------------------------------ */

function splitHashPath(raw) {
  const cleaned = String(raw ?? '').replace(/^#/, '').replace(/^\/+/, '');
  const q = cleaned.indexOf('?');
  const routePart = (q >= 0 ? cleaned.slice(0, q) : cleaned).trim();
  const query = q >= 0 ? cleaned.slice(q + 1) : '';
  return { routePart, query };
}

function parseHash(hash) {
  const raw = typeof hash === 'string' ? hash : String(location.hash || '');
  const { routePart, query } = splitHashPath(raw);
  if (!PAGE_MAP.has(routePart)) return { route: 'overview', params: {} };
  const params = {};
  if (query) {
    const usp = new URLSearchParams(query);
    for (const [k, v] of usp) {
      if (k) params[k] = v;
    }
  }
  return { route: routePart, params };
}

function buildHash(route, params = {}) {
  const r = PAGE_MAP.has(route) ? route : 'overview';
  const usp = new URLSearchParams();
  if (params && typeof params === 'object') {
    for (const [k, v] of Object.entries(params)) {
      if (v === null || v === undefined || v === '') continue;
      usp.append(k, String(v));
    }
  }
  const qs = usp.toString();
  return `/${r}${qs ? `?${qs}` : ''}`;
}

function normalizeInitialHash() {
  const raw = String(location.hash || '');
  const { routePart } = splitHashPath(raw);
  if (PAGE_MAP.has(routePart)) return;
  const hash = buildHash('overview', {});
  try {
    history.replaceState(null, '', `#${hash}`);
  } catch {
    location.replace(`#${hash}`);
  }
}

export function navigate(route, params = {}, { replace = false } = {}) {
  const target = PAGE_MAP.has(route) ? route : 'overview';
  const hash = buildHash(target, params);
  const currentRaw = String(location.hash || '');
  const parsedCurrent = parseHash(currentRaw);
  const current = buildHash(parsedCurrent.route, parsedCurrent.params);
  // Same target: hashchange will not fire, so force a render here.
  if (hash === current || hash === currentRaw || `#${hash}` === currentRaw) {
    renderRoute(true);
    return;
  }
  if (replace) location.replace(`#${hash}`);
  else location.hash = hash;
}

export function updateParams(partial, { replace = true } = {}) {
  const parsed = parseHash();
  const route = parsed.route;
  const next = { ...parsed.params };
  if (partial && typeof partial === 'object') {
    for (const [k, v] of Object.entries(partial)) {
      if (v === null || v === undefined || v === '') delete next[k];
      else next[k] = String(v);
    }
  }
  const hash = buildHash(route, next);
  const currentRaw = String(location.hash || '');
  const current = buildHash(route, parsed.params);
  if (hash === current || `#${hash}` === currentRaw) return;
  if (replace) {
    // replaceState does not fire hashchange — render directly.
    try {
      history.replaceState(null, '', `#${hash}`);
    } catch {
      location.hash = hash;
      return;
    }
    renderRoute();
  } else {
    location.hash = hash;
  }
}

export function getRange() {
  return RANGES.includes(state.range) ? state.range : 'all';
}

function setRange(value) {
  const v = String(value ?? '');
  if (!RANGES.includes(v)) return;
  if (v !== state.range) {
    state.range = v;
    try { localStorage.setItem(RANGE_KEY, v); } catch { /* ignore */ }
  }
  renderRoute();
}

/* ------------------------------------------------------------------ */
/* Status + settings helpers                                           */
/* ------------------------------------------------------------------ */

function statusSettings() {
  const st = state.status;
  const s = st && typeof st === 'object' ? st.settings : null;
  return s && typeof s === 'object' ? s : {};
}

function localTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
}

async function loadStatus() {
  try {
    const st = await api('/api/status');
    if (st && typeof st === 'object') {
      state.status = st;
      state.statusError = null;
      statusSeq += 1;
      return st;
    }
    state.statusError = 'The local server returned an empty status payload.';
    return null;
  } catch (err) {
    state.statusError = err && typeof err.message === 'string' && err.message.trim()
      ? err.message
      : 'Cannot reach the local LarpCode Usage server.';
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Theme                                                               */
/* ------------------------------------------------------------------ */

function cachedTheme() {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return VALID_THEMES.includes(t) ? t : null;
  } catch {
    return null;
  }
}

function resolveTheme(theme) {
  const t = VALID_THEMES.includes(theme) ? theme : 'light';
  if (t !== 'system') return t;
  let dark = false;
  if (darkMql) dark = !!darkMql.matches;
  else if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try { dark = !!window.matchMedia('(prefers-color-scheme: dark)').matches; } catch { dark = false; }
  }
  return dark ? 'dark' : 'light';
}

function applyTheme(theme) {
  if (typeof document === 'undefined') return;
  const resolved = resolveTheme(theme);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
}

function applyThemeFromSettings() {
  const saved = statusSettings().theme;
  const previewing = VALID_THEMES.includes(state.previewTheme);
  const theme = previewing
    ? state.previewTheme
    : (VALID_THEMES.includes(saved) ? saved : (cachedTheme() || 'light'));
  if (!previewing) {
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
  }
  applyTheme(theme);
}

if (darkMql) {
  const onSystemThemeChange = () => {
    if (state.previewTheme) return;
    const saved = statusSettings().theme;
    const raw = VALID_THEMES.includes(saved) ? saved : (state.status ? 'light' : (cachedTheme() || 'light'));
    if (raw === 'system') applyTheme('system');
  };
  if (typeof darkMql.addEventListener === 'function') darkMql.addEventListener('change', onSystemThemeChange);
  else if (typeof darkMql.addListener === 'function') darkMql.addListener(onSystemThemeChange);
}

/* ------------------------------------------------------------------ */
/* Shell chrome: rail, topbar, statusbar                               */
/* ------------------------------------------------------------------ */

const CLAY_MARK_SVG = '<svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true" focusable="false">'
  + '<rect width="28" height="28" rx="8" fill="var(--clay-500)"></rect>'
  + '<circle cx="9.6" cy="18.4" r="2.5" fill="var(--clay-ink)"></circle>'
  + '<circle cx="14" cy="14" r="2.9" fill="var(--clay-ink)"></circle>'
  + '<circle cx="18.4" cy="9.6" r="3.3" fill="var(--clay-ink)"></circle>'
  + '</svg>';

function makeNavLink(page) {
  const link = el('a', {
    class: 'rail__link',
    href: `#/${page.id}`,
    'data-route': page.id,
    title: page.label,
    'aria-label': page.label
  });
  link.innerHTML = `${iconSvg(page.icon, 18)}<span class="rail__link-label">${esc(page.label)}</span>`;
  link.addEventListener('click', (e) => {
    if (location.hash === link.getAttribute('href')) {
      e.preventDefault();
      renderRoute(true);
    }
  });
  return link;
}

function updateActiveNav(route) {
  if (typeof document === 'undefined') return;
  const active = route || state.route || parseHash().route;
  for (const link of document.querySelectorAll('.rail__link[data-route]')) {
    const isActive = link.getAttribute('data-route') === active;
    link.classList.toggle('is-active', isActive);
    if (isActive) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function updateRailSync() {
  const box = document.querySelector('#rail .rail__sync');
  if (!box) return;
  const dot = box.querySelector('.dot');
  const text = box.querySelector('.rail__sync-text');
  const st = state.status;
  let tone = 'danger';
  let label = 'Offline';
  let title = state.statusError || 'Cannot reach the local LarpCode Usage server.';
  if (st && typeof st === 'object') {
    const src = st.source && typeof st.source === 'object' ? st.source : {};
    const last = src.lastSyncAt ?? st.lastSyncAt ?? null;
    if (src.syncing === true) {
      tone = src.readable === true ? 'good' : 'warn';
      label = (src.readable === true || last) ? 'Syncing…' : 'Syncing first time…';
      title = 'Reading the LarpCode database (read-only)…';
    } else if (src.readable) {
      tone = 'good';
      label = last ? `Synced ${fmtRelative(last)}` : 'Connected';
      title = label;
    } else {
      tone = 'warn';
      label = 'Source offline';
      title = [src.error, src.lastSyncError].filter((x) => typeof x === 'string' && x.trim()).join(' · ')
        || 'Source unavailable — showing the saved ledger.';
    }
  }
  if (dot) dot.className = `dot dot--${tone}`;
  if (text) text.textContent = label;
  box.setAttribute('title', title);
}

function renderRail() {
  const rail = dom.rail || byId('rail');
  if (!rail) return;
  const brand = el('a', { class: 'rail__brand', href: '#/overview', 'aria-label': 'LarpCode Usage — overview' },
    el('span', { class: 'rail__mark', html: CLAY_MARK_SVG }),
    el('span', { class: 'rail__wordmark' }, 'LarpCode', el('span', { class: 'rail__wordmark-sub', text: 'Usage' }))
  );
  brand.addEventListener('click', (e) => {
    if (location.hash === '#/overview') {
      e.preventDefault();
      renderRoute(true);
    }
  });

  const nav = el('nav', { class: 'rail__nav', 'aria-label': 'Dashboard sections' });
  for (const p of PAGES) {
    if (p.id !== 'settings') nav.appendChild(makeNavLink(p));
  }

  const foot = el('div', { class: 'rail__foot' });
  foot.appendChild(el('div', { class: 'rail__sync' },
    el('span', { class: 'dot dot--warn', 'aria-hidden': 'true' }),
    el('span', { class: 'rail__sync-text', text: 'Connecting…' })
  ));
  foot.appendChild(makeNavLink(PAGE_MAP.get('settings')));

  rail.replaceChildren(brand, nav, foot);
  updateActiveNav(state.route || parseHash().route);
  updateRailSync();
}

function updatePendingButton() {
  const btn = byId('pending-update');
  if (!btn) return;
  const show = !!state.pendingUpdate;
  btn.hidden = !show;
  // Author CSS sets display on .update-pulse, which outranks the UA [hidden] rule.
  btn.style.display = show ? '' : 'none';
}

function setSyncing(on) {
  state.syncing = !!on;
  const btn = byId('refresh-btn');
  if (!btn) return;
  btn.disabled = !!on;
  btn.setAttribute('aria-busy', on ? 'true' : 'false');
  btn.classList.toggle('is-syncing', !!on);
  const label = btn.querySelector('span');
  if (label) label.textContent = on ? 'Syncing…' : 'Refresh';
}

function renderTopbar() {
  const host = dom.topbar || byId('topbar');
  if (!host) return;
  const initial = PAGE_MAP.get(state.route) || PAGE_MAP.get(parseHash().route) || PAGE_MAP.get('overview');
  const titles = el('div', { class: 'topbar__titles' },
    el('h1', { id: 'page-title', text: initial.title }),
    el('p', { id: 'page-subtitle', text: initial.subtitle })
  );
  const slot = el('div', { id: 'topbar-slot', class: 'topbar__slot' });
  const pending = el('button', {
    id: 'pending-update', class: 'update-pulse', type: 'button',
    'aria-label': 'New data available — refresh',
    text: 'New data · Refresh'
  });
  pending.addEventListener('click', () => { refresh(); });
  const refreshBtn = el('button', {
    id: 'refresh-btn', class: 'btn btn--sm', type: 'button', 'aria-label': 'Refresh usage data'
  });
  refreshBtn.innerHTML = `${iconSvg('refresh', 15)}<span>Refresh</span>`;
  refreshBtn.addEventListener('click', () => { refresh({ sync: true }); });
  const actions = el('div', { class: 'topbar__actions', id: 'topbar-actions' }, slot, pending, refreshBtn);
  host.replaceChildren(titles, actions);
  updatePendingButton();
  setSyncing(state.syncing);
}

function renderStatusbar() {
  const host = dom.statusbar || byId('statusbar');
  if (!host) return;
  const st = state.status;
  const groupLeft = el('div', { class: 'statusbar__group' });
  const groupRight = el('div', { class: 'statusbar__group' });

  let tone = 'danger';
  let label = 'Server unreachable';
  let title = state.statusError || '';
  let detail = '';

  if (st && typeof st === 'object') {
    const src = st.source && typeof st.source === 'object' ? st.source : {};
    const ledger = st.ledger && typeof st.ledger === 'object' ? st.ledger : {};
    const syncing = src.syncing === true;
    if (syncing) {
      tone = src.readable ? 'good' : 'warn';
      label = src.readable ? 'LarpCode DB connected' : 'Importing LarpCode DB…';
    } else if (src.readable) {
      tone = 'good';
      label = 'LarpCode DB connected';
    } else {
      tone = 'danger';
      label = 'Source unavailable — showing saved ledger';
    }
    title = [src.error, src.lastSyncError].filter((x) => typeof x === 'string' && x.trim()).join(' · ') || state.statusError || '';
    const last = src.lastSyncAt ?? st.lastSyncAt ?? null;
    const records = isNum(ledger.records) ? Number(ledger.records) : 0;
    const countText = `${fmtInt(records)} ${pluralize(records, 'response')}`;
    if (syncing && !src.readable) detail = `Syncing… · ${countText}`;
    else detail = last ? `Synced ${fmtRelative(last)} · ${countText}` : `Not synced yet · ${countText}`;
  }

  groupLeft.appendChild(el('span', { class: `dot dot--${tone}`, 'aria-hidden': 'true' }));
  groupLeft.appendChild(el('span', { class: 'statusbar__item', text: label }));
  if (detail) groupLeft.appendChild(el('span', { class: 'statusbar__item', text: detail, title: detail }));
  if (title) groupLeft.setAttribute('title', title);

  const tz = (st && typeof st.timezone === 'string' && st.timezone.trim()) || localTimeZone();
  if (tz) groupRight.appendChild(el('span', { class: 'statusbar__item statusbar__extra', text: tz, title: `Timezone: ${tz}` }));
  groupRight.appendChild(el('span', { class: 'statusbar__item statusbar__extra', text: 'Local only' }));

  host.replaceChildren(groupLeft, groupRight);
}

function applyChrome() {
  const page = PAGE_MAP.get(state.route) || PAGE_MAP.get(parseHash().route) || PAGE_MAP.get('overview');
  const titleEl = byId('page-title');
  const subEl = byId('page-subtitle');
  if (titleEl && titleEl.textContent !== page.title) titleEl.textContent = page.title;
  if (subEl && subEl.textContent !== page.subtitle) subEl.textContent = page.subtitle;
  updateActiveNav(page.id);
  updateRailSync();
  renderStatusbar();
  updatePendingButton();
  setSyncing(state.syncing);
}

function setActions(node) {
  const slot = byId('topbar-slot');
  if (!slot) return;
  slot.replaceChildren();
  actionSlotEl = null;
  if (node instanceof Node) {
    actionSlotEl = node;
    slot.appendChild(node);
  }
}

/* ------------------------------------------------------------------ */
/* Drawer                                                              */
/* ------------------------------------------------------------------ */

function openDrawer({ title = '', kicker = '', subtitle = '', content = null, width = 440, onClose = null } = {}) {
  const root = dom.drawerRoot || byId('drawer-root');
  if (!root) return;
  if (state.drawerOpen) closeDrawer({ restoreFocus: false });

  drawerReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  drawerOnClose = typeof onClose === 'function' ? onClose : null;

  const w = Number(width);
  const px = Number.isFinite(w) && w > 0 ? Math.round(w) : 440;

  const drawer = el('aside', {
    class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'drawer-title', tabindex: '-1'
  });
  drawer.style.setProperty('--drawer-w', `${px}px`);

  const titleText = title === null || title === undefined ? '' : String(title);
  const kickerText = kicker === null || kicker === undefined ? '' : String(kicker);
  const subtitleText = subtitle === null || subtitle === undefined ? '' : String(subtitle);

  const head = el('header', { class: 'drawer__head' },
    el('div', {},
      el('p', { class: 'drawer__kicker', text: kickerText, hidden: !kickerText }),
      el('h2', { class: 'drawer__title', id: 'drawer-title', text: titleText }),
      el('p', { class: 'drawer__subtitle', text: subtitleText, hidden: !subtitleText })
    ),
    el('button', {
      class: 'btn btn--ghost btn--icon drawer__close', type: 'button', 'aria-label': 'Close panel',
      html: iconSvg('close', 18)
    })
  );
  head.querySelector('.drawer__close').addEventListener('click', () => closeDrawer());

  const body = el('div', { class: 'drawer__body' });
  if (content instanceof Node) body.appendChild(content);
  else if (typeof content === 'string') body.innerHTML = content; // trusted HTML by contract

  drawer.appendChild(head);
  drawer.appendChild(body);

  const overlay = el('div', { class: 'drawer-overlay', 'data-drawer-close': '' });
  overlay.addEventListener('click', () => closeDrawer());

  root.replaceChildren(overlay, drawer);
  root.hidden = false;
  document.body.classList.add('has-drawer');
  state.drawerOpen = true;

  drawerKeyHandler = (e) => {
    if (!state.drawerOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeDrawer();
      return;
    }
    if (e.key !== 'Tab') return;
    const panel = root.querySelector('.drawer');
    if (!panel) return;
    const items = Array.from(panel.querySelectorAll(FOCUSABLE_SELECTOR))
      .filter((n) => n instanceof HTMLElement && n.getClientRects().length > 0);
    if (!items.length) {
      e.preventDefault();
      panel.focus({ preventScroll: true });
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (!panel.contains(active)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
      return;
    }
    if (e.shiftKey && (active === first || active === panel)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };
  document.addEventListener('keydown', drawerKeyHandler, true);

  try { drawer.focus({ preventScroll: true }); } catch { try { drawer.focus(); } catch { /* ignore */ } }
}

function closeDrawer({ restoreFocus = true } = {}) {
  const root = dom.drawerRoot || byId('drawer-root');
  if (!state.drawerOpen) {
    if (root && !root.hidden) {
      root.hidden = true;
      root.replaceChildren();
      document.body.classList.remove('has-drawer');
    }
    return;
  }
  if (drawerKeyHandler) {
    document.removeEventListener('keydown', drawerKeyHandler, true);
    drawerKeyHandler = null;
  }
  state.drawerOpen = false;
  document.body.classList.remove('has-drawer');
  if (root) {
    root.hidden = true;
    root.replaceChildren();
  }
  const onClose = drawerOnClose;
  drawerOnClose = null;
  const returnTo = drawerReturnFocus;
  drawerReturnFocus = null;
  if (typeof onClose === 'function') {
    try { onClose(); } catch { /* page handler */ }
  }
  if (restoreFocus && returnTo && returnTo.isConnected && typeof returnTo.focus === 'function') {
    try { returnTo.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
}

/* ------------------------------------------------------------------ */
/* Page lifecycle                                                      */
/* ------------------------------------------------------------------ */

function runCleanups() {
  const fns = cleanups;
  cleanups = [];
  for (const fn of fns) {
    try { fn(); } catch { /* page cleanup */ }
  }
}

function makeCtx(route, params, signal, isCurrent) {
  const ownCleanups = cleanups;
  return {
    route,
    params,
    navigate,
    updateParams,
    api,
    refresh,
    getStatus: () => state.status,
    getSettings: () => (state.status && state.status.settings) || {},
    getRange,
    setRange,
    openDrawer,
    closeDrawer,
    toast,
    previewTheme(theme) {
      const t = VALID_THEMES.includes(theme) ? theme : 'light';
      state.previewTheme = t;
      applyTheme(t);
    },
    setActions(node) {
      if (!isCurrent()) return;
      setActions(node);
    },
    setPageState(next) {
      if (!isCurrent()) return;
      const view = byId('view');
      if (view && (next === 'ready' || next === 'error' || next === 'loading')) view.dataset.pageState = next;
    },
    onCleanup(fn) {
      if (typeof fn !== 'function') return;
      if (isCurrent() && cleanups === ownCleanups) ownCleanups.push(fn);
      else { try { fn(); } catch { /* stale cleanup */ } }
    },
    signal,
    isCurrent
  };
}

function renderPageError(view, message, retry) {
  view.replaceChildren(errorState(new Error(message), retry));
  view.setAttribute('aria-busy', 'false');
  view.dataset.pageState = 'error';
}

export async function renderRoute(force = false) {
  if (typeof document === 'undefined') return;
  const token = ++renderToken;
  const isCurrent = () => token === renderToken;

  const rawHash = String(location.hash || '');
  const parsed = parseHash(rawHash);
  const route = parsed.route;
  const params = parsed.params;
  if (!PAGE_MAP.has(splitHashPath(rawHash).routePart)) {
    try { history.replaceState(null, '', `#${buildHash(route, {})}`); } catch { /* ignore */ }
  }
  const page = PAGE_MAP.get(route) || PAGE_MAP.get('overview');

  state.route = page.id;
  state.params = { ...params };
  document.documentElement.dataset.route = page.id;
  document.title = `${page.title} · ${APP_TITLE}`;

  // Tear down the previous page.
  if (pageAbort) {
    try { pageAbort.abort(); } catch { /* ignore */ }
    pageAbort = null;
  }
  runCleanups();
  closeDrawer({ restoreFocus: false });
  setActions(null);
  if (state.pendingUpdate) {
    state.pendingUpdate = false;
    updatePendingButton();
  }
  // Leaving a page drops any unsaved theme preview.
  if (state.previewTheme) {
    state.previewTheme = null;
    applyThemeFromSettings();
  }

  const view = dom.view || byId('view');
  applyChrome();
  if (!view) return;

  view.scrollTop = 0;
  view.setAttribute('aria-busy', 'true');
  view.dataset.pageState = 'loading';
  view.replaceChildren(skeleton('dashboard'));

  const controller = new AbortController();
  pageAbort = controller;
  cleanups = [];
  const ctx = makeCtx(page.id, state.params, controller.signal, isCurrent);

  try {
    const url = new URL(`./pages/${page.id}.js`, import.meta.url).href;
    let mod;
    try {
      mod = await import(url);
    } catch {
      if (!isCurrent()) return;
      renderPageError(view, 'This page could not be loaded.', () => renderRoute(true));
      return;
    }
    if (!isCurrent()) return;
    if (!mod || typeof mod.render !== 'function') {
      renderPageError(view, 'This page could not be loaded.', () => renderRoute(true));
      return;
    }
    await mod.render(view, ctx);
    if (!isCurrent()) return;
    view.setAttribute('aria-busy', 'false');
    view.dataset.pageState = 'ready';
  } catch (err) {
    if (!isCurrent()) return;
    if (err && err.name === 'AbortError') return;
    if (controller.signal.aborted) return;
    view.replaceChildren(errorState(err, () => refresh()));
    view.setAttribute('aria-busy', 'false');
    view.dataset.pageState = 'error';
  }
}

export async function refresh({ sync = false } = {}) {
  if (state.syncing) return;
  state.syncing = true;
  setSyncing(true);
  try {
    if (sync) {
      try {
        await api('/api/sync', { method: 'POST' });
      } catch (err) {
        if (err instanceof ApiError) toast(err.message || 'Sync failed', 'danger');
        else if (!(err && err.name === 'AbortError')) throw err;
      }
    }
    const st = await loadStatus();
    if (st) {
      state.previewTheme = null;
      applyThemeFromSettings();
    }
  } catch {
    // api() already normalizes failures; never reject to click handlers.
  } finally {
    state.syncing = false;
    setSyncing(false);
    scheduleAutoRefresh();
  }
  state.pendingUpdate = false;
  updatePendingButton();
  await renderRoute(true);
}

/* ------------------------------------------------------------------ */
/* Auto-refresh                                                        */
/* ------------------------------------------------------------------ */

function scheduleAutoRefresh() {
  if (autoRefreshTimer) {
    clearTimeout(autoRefreshTimer);
    autoRefreshTimer = null;
  }
  if (typeof setTimeout !== 'function') return;
  const raw = state.status && state.status.settings ? Number(state.status.settings.refreshSeconds) : NaN;
  const base = Number.isFinite(raw) && raw > 0 ? raw : 20;
  const seconds = clamp(base, 5, 3600);
  const syncing = !!(state.status && state.status.source && state.status.source.syncing === true);
  const delaySeconds = syncing ? Math.min(seconds, 2) : seconds;
  autoRefreshTimer = setTimeout(autoRefreshTick, Math.round(delaySeconds * 1000));
}

async function autoRefreshTick() {
  autoRefreshTimer = null;
  if (state.syncing || autoRefreshInFlight) {
    scheduleAutoRefresh();
    return;
  }
  autoRefreshInFlight = true;
  try {
    let st = null;
    try {
      st = await api('/api/status');
    } catch {
      st = null;
    }
    if (!st || typeof st !== 'object') return;

    const prev = state.status;
    const changed = !prev || st.signature !== prev.signature;
    if (!changed) return;

    state.status = st;
    state.statusError = null;
    statusSeq += 1;
    if (!state.previewTheme) applyThemeFromSettings();
    applyChrome();

    const a = typeof document !== 'undefined' ? document.activeElement : null;
    const editing = !!(a && (a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.tagName === 'TEXTAREA' || a.isContentEditable === true));
    const modalOpen = typeof document !== 'undefined' && typeof document.querySelector === 'function' && !!document.querySelector('.modal');
    if (state.route !== 'settings' && !state.drawerOpen && !editing && !modalOpen) {
      await renderRoute();
    } else {
      state.pendingUpdate = true;
      updatePendingButton();
    }
  } catch {
    // Background refresh must never reject or spam the console; the next tick retries.
  } finally {
    autoRefreshInFlight = false;
    scheduleAutoRefresh();
  }
}

/* ------------------------------------------------------------------ */
/* Boot, state snapshot, global hooks                                  */
/* ------------------------------------------------------------------ */

export function getState() {
  return { ...state, params: { ...state.params } };
}

let chromeEventsBound = false;

function bindChromeEvents() {
  if (chromeEventsBound || typeof window === 'undefined' || typeof document === 'undefined') return;
  chromeEventsBound = true;

  // #refresh-btn and #pending-update clicks are bound in renderTopbar();
  // system theme changes are handled by the matchMedia listener above.

  window.addEventListener('hashchange', () => {
    renderRoute();
  });

  // Global [data-copy] delegation.
  document.addEventListener('click', (e) => {
    const target = e.target;
    const elCopy = target && typeof target.closest === 'function' ? target.closest('[data-copy]') : null;
    if (!elCopy) return;
    const text = elCopy.getAttribute('data-copy') || '';
    copyText(text).then((ok) => {
      toast(ok ? 'Copied' : 'Copy failed', ok ? 'good' : 'danger');
    });
  });

  // Skip link moves focus straight to the main view.
  const skip = byId('skip-link') || document.querySelector('.skip-link');
  if (skip) {
    skip.addEventListener('click', (e) => {
      e.preventDefault();
      const view = dom.view || byId('view');
      if (view && typeof view.focus === 'function') {
        try { view.focus({ preventScroll: false }); } catch { view.focus(); }
      }
    });
  }
}

async function boot() {
  if (state.booted) return;
  if (bootPromise) return bootPromise;
  bootPromise = (async () => {
    try {
      state.range = readStoredRange();
      normalizeInitialHash();
      applyTheme(cachedTheme() || 'light');

      renderRail();
      renderTopbar();
      renderStatusbar();
      bindChromeEvents();

      let st = null;
      try { st = await loadStatus(); } catch { st = null; }

      if (st) {
        applyThemeFromSettings();
        applyChrome();
        scheduleAutoRefresh();
      }

      await renderRoute();
    } catch (err) {
      try {
        const view = dom.view || byId('view');
        if (view) {
          const msg = (err && typeof err.message === 'string' && err.message.trim()) || 'The dashboard could not be started.';
          renderPageError(view, msg, () => renderRoute(true));
        }
      } catch { /* nothing else safe to do */ }
    } finally {
      state.booted = true;
      bootPromise = null;
    }
  })();
  return bootPromise;
}

if (typeof window !== 'undefined') {
  window.__larpcodeUsage = { navigate, refresh, getState, updateParams, version: VERSION };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { boot(); }, { once: true });
  } else {
    boot();
  }
}


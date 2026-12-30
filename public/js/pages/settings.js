import * as UI from '../core.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const VALID_THEMES = ['light', 'dark', 'system'];
const THEME_OPTIONS = [
  { value: 'light', label: 'Light', title: 'Use the light paper theme' },
  { value: 'dark', label: 'Dark', title: 'Use the dark theme' },
  { value: 'system', label: 'System', title: 'Follow the system theme' }
];
const BUDGET_DEFS = [
  { key: 'sessionTokens', id: 'st-session-limit', label: 'Session limit', tag: '5 hours', fallback: 250000000 },
  { key: 'weeklyTokens', id: 'st-weekly-limit', label: 'Weekly limit', tag: '7 days', fallback: 1000000000 },
  { key: 'dailyTokens', id: 'st-daily-limit', label: 'Daily limit', tag: 'optional', fallback: 0 }
];
const BUDGET_KEYS = BUDGET_DEFS.map((d) => d.key);
const DRAFT_KEYS = [
  'dataSourcePath', 'sessionTokens', 'weeklyTokens', 'dailyTokens',
  'weeklyResetDay', 'weeklyResetHour', 'theme', 'refreshSeconds'
];
const MSG_BUDGET = 'Enter a whole number \u2265 0.';
const MSG_REFRESH = 'Enter a whole number from 5 to 3600.';
const DEFAULTS = {
  dataSourcePath: '', sessionTokens: 250000000, weeklyTokens: 1000000000, dailyTokens: 0,
  weeklyResetDay: 1, weeklyResetHour: 0, theme: 'light', refreshSeconds: 20
};

/* ------------------------------------------------------------------ */
/* Value helpers                                                       */
/* ------------------------------------------------------------------ */

function numOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function parseWhole(raw, min, max) {
  const s = String(raw ?? '').trim();
  if (s === '') return null;
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < min || n > max) return null;
  return n;
}

function parseBudget(raw) {
  return parseWhole(raw, 0, Number.MAX_SAFE_INTEGER);
}

function parseRefresh(raw) {
  return parseWhole(raw, 5, 3600);
}

function wholeOr(value, fallback, min, max) {
  const n = parseWhole(value, min, max);
  return n === null ? fallback : n;
}

function normalizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const budgets = src.budgets && typeof src.budgets === 'object' ? src.budgets : {};
  return {
    dataSourcePath: typeof src.dataSourcePath === 'string' ? src.dataSourcePath : '',
    resolvedSourcePath: typeof src.resolvedSourcePath === 'string' ? src.resolvedSourcePath : '',
    autoDetectedPath: typeof src.autoDetectedPath === 'string' ? src.autoDetectedPath : '',
    budgets: {
      sessionTokens: wholeOr(budgets.sessionTokens, DEFAULTS.sessionTokens, 0, Number.MAX_SAFE_INTEGER),
      weeklyTokens: wholeOr(budgets.weeklyTokens, DEFAULTS.weeklyTokens, 0, Number.MAX_SAFE_INTEGER),
      dailyTokens: wholeOr(budgets.dailyTokens, DEFAULTS.dailyTokens, 0, Number.MAX_SAFE_INTEGER)
    },
    weeklyResetDay: wholeOr(src.weeklyResetDay, DEFAULTS.weeklyResetDay, 0, 6),
    weeklyResetHour: wholeOr(src.weeklyResetHour, DEFAULTS.weeklyResetHour, 0, 23),
    theme: VALID_THEMES.includes(src.theme) ? src.theme : DEFAULTS.theme,
    refreshSeconds: wholeOr(src.refreshSeconds, DEFAULTS.refreshSeconds, 5, 3600),
    ledgerPath: typeof src.ledgerPath === 'string' ? src.ledgerPath : ''
  };
}

function toDraft(s) {
  return {
    dataSourcePath: s.dataSourcePath,
    sessionTokens: String(s.budgets.sessionTokens),
    weeklyTokens: String(s.budgets.weeklyTokens),
    dailyTokens: String(s.budgets.dailyTokens),
    weeklyResetDay: String(s.weeklyResetDay),
    weeklyResetHour: String(s.weeklyResetHour),
    theme: s.theme,
    refreshSeconds: String(s.refreshSeconds)
  };
}

function copyDraft(d) {
  return {
    dataSourcePath: d.dataSourcePath,
    sessionTokens: d.sessionTokens,
    weeklyTokens: d.weeklyTokens,
    dailyTokens: d.dailyTokens,
    weeklyResetDay: d.weeklyResetDay,
    weeklyResetHour: d.weeklyResetHour,
    theme: d.theme,
    refreshSeconds: d.refreshSeconds
  };
}

function compareValue(key, raw) {
  if (key === 'dataSourcePath') return String(raw ?? '').trim();
  if (key === 'theme' || key === 'weeklyResetDay' || key === 'weeklyResetHour') return String(raw ?? '');
  const n = parseWhole(raw, 0, Number.MAX_SAFE_INTEGER);
  return n === null ? `raw:${String(raw ?? '').trim()}` : `n:${n}`;
}

function sameDraft(a, b) {
  return DRAFT_KEYS.every((key) => compareValue(key, a[key]) === compareValue(key, b[key]));
}

function fmtCount(value) {
  const n = numOrNull(value);
  return UI.fmtInt(n === null ? 0 : Math.max(0, Math.round(n)));
}

function fmtDateTimeOr(value) {
  const n = numOrNull(value);
  return n === null ? '\u2014' : UI.fmtDateTime(n);
}

function fmtBytes(value) {
  const n = numOrNull(value);
  if (n === null || n < 0) return '\u2014';
  if (n < 1024) return `${Math.round(n)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = -1;
  do { v /= 1024; i += 1; } while (v >= 1024 && i < units.length - 1);
  const digits = v >= 100 ? 0 : v >= 10 ? 1 : 2;
  return `${v.toFixed(digits)} ${units[i]}`;
}

function computeNextReset(nowMs, day, hour) {
  const now = new Date(nowMs);
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  const back = ((now.getDay() - day) % 7 + 7) % 7;
  let start = new Date(y, m, d - back, hour, 0, 0, 0);
  if (start.getTime() > nowMs) start = new Date(y, m, d - back - 7, hour, 0, 0, 0);
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7, hour, 0, 0, 0);
}

function formatResetAt(date) {
  return date.toLocaleString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true
  });
}

function budgetPreviewText(raw) {
  const n = parseBudget(raw);
  if (n === null) return '= \u2014';
  if (n === 0) return '= No limit (0)';
  return `= ${UI.fmtTokens(n)} tokens (${UI.fmtTokensFull(n)})`;
}

function clientSummary(count) {
  return `Fix ${count} highlighted ${UI.pluralize(count, 'field')} before saving.`;
}

function localTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function storeThemePreference(value) {
  try {
    localStorage.setItem('lcu.theme', value);
  } catch { /* storage unavailable — the preview still applies */ }
}

/* ------------------------------------------------------------------ */
/* Markup builders                                                     */
/* ------------------------------------------------------------------ */

function buildOfflineBanner() {
  const banner = document.createElement('div');
  banner.className = 'banner banner--warn st-offline';
  banner.setAttribute('role', 'status');
  banner.innerHTML = `${UI.icon('alert', 16)}<span>LarpCode source is offline \u2014 showing the saved ledger.</span>`
    + '<button type="button" class="link">Review data source</button>';
  banner.querySelector('button').addEventListener('click', () => {
    const input = document.getElementById('st-datasource');
    if (!input) return;
    input.scrollIntoView({ block: 'center' });
    input.focus({ preventScroll: true });
  });
  return banner;
}

function budgetFieldHtml(def, value) {
  return `
    <div class="field st-budget-field">
      <label class="field__label st-budget-label" for="${def.id}">
        <span>${UI.esc(def.label)}</span>
        <span class="st-tag">${UI.esc(def.tag)}</span>
      </label>
      <div class="st-number">
        <input class="input" id="${def.id}" name="${def.key}" type="number" min="0" step="1" inputmode="numeric"
          value="${UI.esc(value)}" aria-describedby="${def.id}-preview ${def.id}-error">
        <span class="st-number__unit" aria-hidden="true">tokens</span>
      </div>
      <p class="field__hint st-preview" id="${def.id}-preview">${UI.esc(budgetPreviewText(value))}</p>
      <p class="field__error" id="${def.id}-error" hidden></p>
    </div>`;
}

function buildSettingsDom(status, settings, ctx) {
  const source = status.source && typeof status.source === 'object' ? status.source : {};
  const ledger = status.ledger && typeof status.ledger === 'object' ? status.ledger : {};
  const app = status.app && typeof status.app === 'object' ? status.app : {};
  const nowMs = numOrNull(app.now) ?? Date.now();
  const readable = source.readable === true;
  const sourceSyncing = source.syncing === true;

  const resolvedPath = settings.resolvedSourcePath || (typeof source.path === 'string' ? source.path : '');
  const autoPath = settings.autoDetectedPath || '';
  const ledgerPath = (typeof ledger.path === 'string' && ledger.path) || settings.ledgerPath || '';
  const sourceError = (typeof source.error === 'string' && source.error.trim())
    ? source.error.trim()
    : (typeof source.lastSyncError === 'string' && source.lastSyncError.trim() ? source.lastSyncError.trim() : '');

  const lastSyncAt = numOrNull(source.lastSyncAt);

  let statusNote = 'Reading the live LarpCode database in read-only mode.';
  if (!readable) {
    statusNote = sourceSyncing
      ? (lastSyncAt === null
        ? 'Reading the LarpCode database for the first time…'
        : 'Checking the LarpCode database…')
      : source.exists === false
        ? 'No database file exists at the resolved path yet.'
        : 'Showing the saved ledger until the source can be read again.';
  }

  let lastSyncText = '\u2014';
  if (lastSyncAt !== null) {
    lastSyncText = UI.fmtRelative(lastSyncAt, nowMs);
    const dur = numOrNull(source.lastSyncDurationMs);
    if (dur !== null && dur >= 0) lastSyncText += ` \u00b7 ${UI.fmtInt(Math.round(dur))} ms`;
  }

  const appName = typeof app.name === 'string' && app.name ? app.name : 'LarpCode Usage';
  const appVersion = typeof app.version === 'string' && app.version ? app.version : (UI.VERSION || '1.0.0');
  const tz = (typeof status.timezone === 'string' && status.timezone.trim()) || localTimeZone();
  let saved = toDraft(settings);
  let draft = copyDraft(saved);

  const weekdayOptions = WEEKDAYS.map((name, i) => (
    `<option value="${i}"${String(i) === draft.weeklyResetDay ? ' selected' : ''}>${UI.esc(name)}</option>`
  )).join('');
  const hourOptions = Array.from({ length: 24 }, (_, h) => {
    const label = `${String(h).padStart(2, '0')}:00`;
    return `<option value="${h}"${String(h) === draft.weeklyResetHour ? ' selected' : ''}>${label}</option>`;
  }).join('');

  const initialDay = Number(draft.weeklyResetDay);
  const initialHour = Number(draft.weeklyResetHour);
  const initialReset = `Next reset: ${formatResetAt(computeNextReset(nowMs, initialDay, initialHour))}`;

  const root = document.createElement('div');
  root.className = 'page-stack';
  root.dataset.page = 'settings';

  if (status.source && status.source.readable === false && status.source.syncing !== true) {
    root.appendChild(buildOfflineBanner());
  }

  const form = document.createElement('form');
  form.className = 'st-form';
  form.id = 'st-form';
  form.noValidate = true;
  form.setAttribute('novalidate', '');
  form.innerHTML = `
    <div class="st-savebar" id="st-savebar">
      <div class="banner banner--danger st-banner" id="st-banner" role="alert" hidden></div>
      <div class="st-savebar__row">
        <p class="st-savebar__state" id="st-save-state" aria-live="polite">No unsaved changes</p>
        <div class="st-savebar__actions">
          <button type="button" class="btn btn--ghost" id="st-reset" disabled>Reset changes</button>
          <button type="submit" class="btn btn--primary" id="st-save" disabled>Save changes</button>
        </div>
      </div>
    </div>

    <section class="card st-card st-card--source" aria-labelledby="st-ds-title">
      <div class="card__head st-card__head">
        <div class="st-card__title-group">
          <span class="st-card__icon" aria-hidden="true">${UI.icon('database', 18)}</span>
          <div class="st-card__titles">
            <h2 class="card__title st-card__title" id="st-ds-title">Data source</h2>
            <p class="st-card__desc">The read-only LarpCode database this ledger follows.</p>
          </div>
        </div>
        <div class="st-card__actions">
          ${readable
            ? `<span class="badge badge--good">${UI.icon('check', 12)}Connected</span>`
            : sourceSyncing
              ? `<span class="badge badge--warn">${UI.icon('sync', 12)}Syncing…</span>`
              : `<span class="badge badge--danger">${UI.icon('alert', 12)}Source unavailable</span>`}
          <button type="button" class="btn btn--sm st-sync" id="st-sync">
            ${UI.icon('sync', 15)}<span id="st-sync-label">Sync now</span>
          </button>
        </div>
      </div>
      <div class="st-ds-body">
        <div class="st-ds-col">
          <p class="st-ds-status">
            <span class="dot ${readable ? 'dot--good' : sourceSyncing ? 'dot--warn' : 'dot--danger'}" aria-hidden="true"></span>
            <span>${UI.esc(statusNote)}</span>
          </p>
          ${sourceError ? `
            <div class="st-ds-error" role="status">
              ${UI.icon('alert', 16)}
              <div class="st-ds-error__body">
                <span class="st-ds-error__title">Last sync error</span>
                <span class="st-ds-error__msg">${UI.esc(sourceError)}</span>
              </div>
            </div>` : ''}
          <dl class="st-kv">
            <div class="st-kv__row">
              <dt class="st-kv__label">Resolved source path</dt>
              <dd class="st-kv__value">
                <div class="st-path st-path--action">
                  <span class="mono st-path__text" title="${UI.esc(resolvedPath)}">${UI.esc(resolvedPath || '\u2014')}</span>
                  ${resolvedPath ? `<button type="button" class="btn btn--ghost btn--icon btn--sm st-copy" data-copy="${UI.esc(resolvedPath)}" aria-label="Copy resolved source path" title="Copy resolved source path">${UI.icon('copy', 14)}</button>` : ''}
                </div>
              </dd>
            </div>
            <div class="st-kv__row">
              <dt class="st-kv__label">Auto-detected path</dt>
              <dd class="st-kv__value">
                <div class="st-path">
                  <span class="mono st-path__text" title="${UI.esc(autoPath)}">${UI.esc(autoPath || '\u2014')}</span>
                </div>
              </dd>
            </div>
            <div class="st-kv__row">
              <dt class="st-kv__label">Ledger file</dt>
              <dd class="st-kv__value">
                <div class="st-path">
                  <span class="mono st-path__text" title="${UI.esc(ledgerPath)}">${UI.esc(ledgerPath || '\u2014')}</span>
                  <span class="st-size" title="Ledger size on disk">${UI.esc(fmtBytes(ledger.sizeBytes))}</span>
                  ${ledgerPath ? `<button type="button" class="btn btn--ghost btn--icon btn--sm st-copy" data-copy="${UI.esc(ledgerPath)}" aria-label="Copy ledger file path" title="Copy ledger file path">${UI.icon('copy', 14)}</button>` : ''}
                </div>
              </dd>
            </div>
            <div class="st-kv__row">
              <dt class="st-kv__label">First event</dt>
              <dd class="st-kv__value"><span class="st-sync-time">${UI.esc(fmtDateTimeOr(source.firstEventAt))}</span></dd>
            </div>
            <div class="st-kv__row">
              <dt class="st-kv__label">Last event</dt>
              <dd class="st-kv__value"><span class="st-sync-time">${UI.esc(fmtDateTimeOr(source.lastEventAt))}</span></dd>
            </div>
            <div class="st-kv__row">
              <dt class="st-kv__label">Last sync</dt>
              <dd class="st-kv__value"><span class="st-sync-time">${UI.esc(lastSyncText)}</span></dd>
            </div>
          </dl>
        </div>
        <div class="st-ds-col st-ds-col--side">
          <div class="field st-ds-field">
            <label class="field__label" for="st-datasource">Database path</label>
            <input class="input st-input st-input--mono" id="st-datasource" name="dataSourcePath" type="text"
              spellcheck="false" autocomplete="off" placeholder="${UI.esc(autoPath || resolvedPath || 'Path to the LarpCode database')}"
              value="${UI.esc(draft.dataSourcePath)}" aria-describedby="st-datasource-hint">
            <p class="field__hint" id="st-datasource-hint">Leave empty to auto-detect the LarpCode database.</p>
          </div>
          <div class="st-counts" role="group" aria-label="Ledger counts">
            <div class="st-count">
              <p class="st-count__title">Source database</p>
              <div class="st-count__grid">
                <div class="st-count__item"><span class="st-count__num">${UI.esc(fmtCount(source.recordCount))}</span><span class="st-count__label">Responses</span></div>
                <div class="st-count__item"><span class="st-count__num">${UI.esc(fmtCount(source.sessionCount))}</span><span class="st-count__label">Sessions</span></div>
                <div class="st-count__item"><span class="st-count__num">${UI.esc(fmtCount(source.promptCount))}</span><span class="st-count__label">Prompts</span></div>
              </div>
            </div>
            <div class="st-count">
              <p class="st-count__title">Local ledger</p>
              <div class="st-count__grid">
                <div class="st-count__item"><span class="st-count__num">${UI.esc(fmtCount(ledger.records))}</span><span class="st-count__label">Responses</span></div>
                <div class="st-count__item"><span class="st-count__num">${UI.esc(fmtCount(ledger.sessions))}</span><span class="st-count__label">Sessions</span></div>
                <div class="st-count__item"><span class="st-count__num">${UI.esc(fmtCount(ledger.prompts))}</span><span class="st-count__label">Prompts</span></div>
              </div>
            </div>
          </div>
          <p class="st-count-note">The ledger keeps a durable copy, so its totals can be higher than the current source database.</p>
          <p class="st-subnote">${UI.icon('info', 14)}<span>Saving a changed path triggers a fresh sync from that database. Sync now imports new responses without changing settings.</span></p>
        </div>
      </div>
    </section>

    <section class="card st-card st-card--limits" aria-labelledby="st-limits-title">
      <div class="card__head st-card__head">
        <div class="st-card__title-group">
          <span class="st-card__icon" aria-hidden="true">${UI.icon('sliders', 18)}</span>
          <div class="st-card__titles">
            <h2 class="card__title st-card__title" id="st-limits-title">Local watch limits</h2>
            <p class="st-card__desc">Private budgets for the Overview and Usage bars \u2014 never sent to LarpCode.</p>
          </div>
        </div>
      </div>
      <p class="st-intro">LarpCode exposes no plan ceiling, token allowance, or reset schedule on this machine. These local watch limits are yours to set and only draw the usage bars on Overview and Usage. Set any limit to <strong>0</strong> for no limit.</p>
      <div class="st-limits-grid">
        ${BUDGET_DEFS.map((def) => budgetFieldHtml(def, draft[def.key])).join('')}
      </div>
    </section>

    <section class="card st-card st-card--schedule" aria-labelledby="st-reset-title">
      <div class="card__head st-card__head">
        <div class="st-card__title-group">
          <span class="st-card__icon" aria-hidden="true">${UI.icon('calendar', 18)}</span>
          <div class="st-card__titles">
            <h2 class="card__title st-card__title" id="st-reset-title">Weekly reset</h2>
            <p class="st-card__desc">When the weekly token budget starts over, in local time.</p>
          </div>
        </div>
      </div>
      <div class="st-reset-layout">
        <div class="st-reset-fields">
          <div class="st-reset-grid">
            <div class="field">
              <label class="field__label" for="st-reset-day">Weekday</label>
              <select class="select st-input" id="st-reset-day" name="weeklyResetDay">${weekdayOptions}</select>
            </div>
            <div class="field">
              <label class="field__label" for="st-reset-hour">Reset hour</label>
              <select class="select st-input" id="st-reset-hour" name="weeklyResetHour">${hourOptions}</select>
            </div>
          </div>
          <p class="field__hint st-reset-hint" id="st-reset-hint">Weeks start on ${UI.esc(WEEKDAYS[initialDay] || WEEKDAYS[1])} at ${String(initialHour).padStart(2, '0')}:00 local time.</p>
        </div>
        <div class="st-reset-preview">
          <div class="st-reset-preview__head">
            <span class="st-reset-preview__icon" aria-hidden="true">${UI.icon('clock', 15)}</span>
            <p class="st-reset-preview__label">Upcoming</p>
          </div>
          <p class="st-reset-preview__value" id="st-reset-next" aria-live="polite">${UI.esc(initialReset)}</p>
        </div>
      </div>
      <p class="st-info">
        <span class="st-info__icon" aria-hidden="true">${UI.icon('info', 15)}</span>
        <span>Session windows are 5-hour chained windows that start at the first response after the previous window ends; they are not affected by the weekly reset.</span>
      </p>
    </section>

    <section class="card st-card st-card--appearance" aria-labelledby="st-appearance-title">
      <div class="card__head st-card__head">
        <div class="st-card__title-group">
          <span class="st-card__icon" aria-hidden="true">${UI.icon('sun', 18)}</span>
          <div class="st-card__titles">
            <h2 class="card__title st-card__title" id="st-appearance-title">Appearance &amp; refresh</h2>
            <p class="st-card__desc">How the almanac looks and how often it checks for new responses.</p>
          </div>
        </div>
      </div>
      <div class="st-form-grid">
        <div class="field">
          <span class="field__label" id="st-theme-label">Theme</span>
          <div id="st-theme-control"></div>
          <p class="field__hint" id="st-theme-hint">Previewed immediately; saved when you click Save changes.</p>
        </div>
        <div class="field st-refresh-field">
          <label class="field__label" for="st-refresh">Refresh interval</label>
          <div class="st-number">
            <input class="input" id="st-refresh" name="refreshSeconds" type="number" min="5" max="3600" step="1"
              inputmode="numeric" value="${UI.esc(draft.refreshSeconds)}" aria-describedby="st-refresh-hint st-refresh-error">
            <span class="st-number__unit" aria-hidden="true">seconds</span>
          </div>
          <p class="field__hint" id="st-refresh-hint">How often the dashboard checks for new responses.</p>
          <p class="field__error" id="st-refresh-error" hidden></p>
        </div>
      </div>
      <p class="st-quiet">
        <span class="st-quiet__icon" aria-hidden="true">${UI.icon('info', 15)}</span>
        <span>App updates only while this window is open; times when LarpCode Usage is closed are backfilled from LarpCode's local database on next sync.</span>
      </p>
    </section>`;

  const about = document.createElement('section');
  about.className = 'card st-about';
  about.setAttribute('aria-label', 'About LarpCode Usage');
  about.innerHTML = `
    <div class="st-about__main">
      <span class="st-about__icon" aria-hidden="true">${UI.icon('database', 16)}</span>
      <p class="st-about__text">${UI.esc(`${appName} ${appVersion} \u00b7 Local only \u00b7 reads LarpCode's database read-only and never stores prompts, reasoning or tool output.`)}</p>
    </div>
    <p class="st-about__meta">
      <span class="st-about__tz">${UI.icon('globe', 14)}<span>Timezone: <strong>${UI.esc(tz)}</strong></span></span>
    </p>`;

  root.append(form, about);

  /* ---------------------------------------------------------------- */
  /* Wire up controls                                                 */
  /* ---------------------------------------------------------------- */

  const byId = (id) => form.querySelector(`#${id}`);
  const budgetInputs = {};
  const budgetPreviews = {};
  const budgetErrors = {};
  const budgetErrorFlags = {};
  const budgetWraps = {};
  for (const def of BUDGET_DEFS) {
    budgetInputs[def.key] = byId(def.id);
    budgetPreviews[def.key] = byId(`${def.id}-preview`);
    budgetErrors[def.key] = byId(`${def.id}-error`);
    budgetWraps[def.key] = budgetInputs[def.key].closest('.st-number');
    budgetErrorFlags[def.key] = false;
  }

  const dataSourceInput = byId('st-datasource');
  const weekdaySelect = byId('st-reset-day');
  const hourSelect = byId('st-reset-hour');
  const resetHint = byId('st-reset-hint');
  const resetNext = byId('st-reset-next');
  const themeHost = byId('st-theme-control');
  const refreshInput = byId('st-refresh');
  const refreshError = byId('st-refresh-error');
  const refreshWrap = refreshInput.closest('.st-number');
  const syncBtn = byId('st-sync');
  const syncLabel = byId('st-sync-label');
  const bannerEl = byId('st-banner');
  const stateEl = byId('st-save-state');
  const resetBtn = byId('st-reset');
  const saveBtn = byId('st-save');

  let refreshErrorFlag = false;
  let bannerKind = null;
  let saving = false;
  let syncing = false;

  function fieldErrorCount() {
    let count = 0;
    for (const key of BUDGET_KEYS) if (budgetErrorFlags[key]) count += 1;
    if (refreshErrorFlag) count += 1;
    return count;
  }

  function setBudgetError(key, message) {
    const on = !!message;
    budgetErrorFlags[key] = on;
    const input = budgetInputs[key];
    const errEl = budgetErrors[key];
    const wrap = budgetWraps[key];
    if (on) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    if (wrap) wrap.classList.toggle('st-number--invalid', on);
    errEl.textContent = message || '';
    errEl.hidden = !on;
  }

  function setRefreshError(message) {
    const on = !!message;
    refreshErrorFlag = on;
    if (on) refreshInput.setAttribute('aria-invalid', 'true');
    else refreshInput.removeAttribute('aria-invalid');
    if (refreshWrap) refreshWrap.classList.toggle('st-number--invalid', on);
    refreshError.textContent = message || '';
    refreshError.hidden = !on;
  }

  function updateBudgetPreview(key) {
    const text = budgetPreviewText(budgetInputs[key].value);
    const preview = budgetPreviews[key];
    preview.textContent = text;
    preview.classList.toggle('st-preview--invalid', text === '= \u2014');
  }

  function setBanner(message, kind) {
    bannerKind = message ? (kind || null) : null;
    if (!message) {
      bannerEl.hidden = true;
      bannerEl.replaceChildren();
      return;
    }
    bannerEl.className = 'banner banner--danger st-banner';
    bannerEl.setAttribute('role', 'alert');
    bannerEl.innerHTML = `${UI.icon('alert', 16)}<span class="st-banner__text"></span>`;
    bannerEl.querySelector('.st-banner__text').textContent = message;
    bannerEl.hidden = false;
  }

  function updateClientBanner() {
    if (bannerKind !== 'client') return;
    const count = fieldErrorCount();
    if (count === 0) {
      setBanner('', null);
      return;
    }
    const textEl = bannerEl.querySelector('.st-banner__text');
    if (textEl) textEl.textContent = clientSummary(count);
  }

  function syncDirtyUi() {
    const dirty = !sameDraft(draft, saved);
    const errors = fieldErrorCount();
    saveBtn.disabled = saving || !dirty;
    resetBtn.disabled = saving || (!dirty && errors === 0 && !bannerKind);
    stateEl.textContent = saving ? 'Saving\u2026' : (dirty ? 'Unsaved changes' : 'No unsaved changes');
    stateEl.classList.toggle('st-savebar__state--dirty', dirty && !saving);
  }

  function afterEdit() {
    if (bannerKind === 'server') setBanner('', null);
    else if (bannerKind === 'client') updateClientBanner();
    syncDirtyUi();
  }

  function updateResetUi() {
    const dayRaw = Number(weekdaySelect.value);
    const hourRaw = Number(hourSelect.value);
    const day = Number.isInteger(dayRaw) && dayRaw >= 0 && dayRaw <= 6 ? dayRaw : DEFAULTS.weeklyResetDay;
    const hour = Number.isInteger(hourRaw) && hourRaw >= 0 && hourRaw <= 23 ? hourRaw : DEFAULTS.weeklyResetHour;
    resetHint.textContent = `Weeks start on ${WEEKDAYS[day]} at ${String(hour).padStart(2, '0')}:00 local time.`;
    resetNext.textContent = `Next reset: ${formatResetAt(computeNextReset(nowMs, day, hour))}`;
  }

  function validateBudgets() {
    let first = null;
    let count = 0;
    for (const key of BUDGET_KEYS) {
      const ok = parseBudget(budgetInputs[key].value) !== null;
      setBudgetError(key, ok ? '' : MSG_BUDGET);
      if (!ok) {
        count += 1;
        if (!first) first = budgetInputs[key];
      }
    }
    return { first, count };
  }

  function validateAllFields() {
    const budgets = validateBudgets();
    const refreshOk = parseRefresh(refreshInput.value) !== null;
    setRefreshError(refreshOk ? '' : MSG_REFRESH);
    if (!refreshOk) {
      return { first: budgets.first || refreshInput, count: budgets.count + 1 };
    }
    return { first: budgets.first, count: budgets.count };
  }

  function buildPayload() {
    const sessionTokens = parseBudget(budgetInputs.sessionTokens.value);
    const weeklyTokens = parseBudget(budgetInputs.weeklyTokens.value);
    const dailyTokens = parseBudget(budgetInputs.dailyTokens.value);
    const refreshSeconds = parseRefresh(refreshInput.value);
    const weeklyResetDay = parseWhole(weekdaySelect.value, 0, 6);
    const weeklyResetHour = parseWhole(hourSelect.value, 0, 23);
    if (sessionTokens === null || weeklyTokens === null || dailyTokens === null || refreshSeconds === null
      || weeklyResetDay === null || weeklyResetHour === null || !VALID_THEMES.includes(draft.theme)) {
      return null;
    }
    return {
      dataSourcePath: draft.dataSourcePath.trim(),
      budgets: { sessionTokens, weeklyTokens, dailyTokens },
      weeklyResetDay,
      weeklyResetHour,
      theme: draft.theme,
      refreshSeconds
    };
  }

  function applyDraftToForm() {
    dataSourceInput.value = draft.dataSourcePath;
    for (const def of BUDGET_DEFS) {
      budgetInputs[def.key].value = draft[def.key];
      setBudgetError(def.key, '');
      updateBudgetPreview(def.key);
    }
    weekdaySelect.value = draft.weeklyResetDay;
    hourSelect.value = draft.weeklyResetHour;
    updateResetUi();
    refreshInput.value = draft.refreshSeconds;
    setRefreshError('');
    refreshErrorFlag = false;
    const segButtons = themeHost.querySelectorAll('.seg__btn');
    segButtons.forEach((btn, i) => {
      const opt = THEME_OPTIONS[i];
      btn.setAttribute('aria-pressed', String(!!opt && opt.value === draft.theme));
    });
  }

  const themeSeg = UI.segmented({
    options: THEME_OPTIONS,
    value: draft.theme,
    ariaLabel: 'Theme',
    onChange: (value) => {
      if (!VALID_THEMES.includes(value)) return;
      draft.theme = value;
      storeThemePreference(value);
      ctx.previewTheme(value);
      afterEdit();
    }
  });
  themeSeg.classList.add('st-theme-seg');
  themeHost.appendChild(themeSeg);

  dataSourceInput.addEventListener('input', () => {
    draft.dataSourcePath = dataSourceInput.value;
    afterEdit();
  });

  for (const def of BUDGET_DEFS) {
    budgetInputs[def.key].addEventListener('input', () => {
      draft[def.key] = budgetInputs[def.key].value;
      updateBudgetPreview(def.key);
      setBudgetError(def.key, parseBudget(budgetInputs[def.key].value) === null ? MSG_BUDGET : '');
      afterEdit();
    });
  }

  weekdaySelect.addEventListener('change', () => {
    draft.weeklyResetDay = weekdaySelect.value;
    updateResetUi();
    afterEdit();
  });

  hourSelect.addEventListener('change', () => {
    draft.weeklyResetHour = hourSelect.value;
    updateResetUi();
    afterEdit();
  });

  refreshInput.addEventListener('input', () => {
    draft.refreshSeconds = refreshInput.value;
    setRefreshError(parseRefresh(refreshInput.value) === null ? MSG_REFRESH : '');
    afterEdit();
  });

  resetBtn.addEventListener('click', () => {
    if (saving) return;
    draft = copyDraft(saved);
    applyDraftToForm();
    setBanner('', null);
    storeThemePreference(saved.theme);
    ctx.previewTheme(saved.theme);
    syncDirtyUi();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving) return;
    setBanner('', null);
    const { first, count } = validateAllFields();
    if (count > 0) {
      setBanner(clientSummary(count), 'client');
      syncDirtyUi();
      if (first) first.focus();
      return;
    }
    const payload = buildPayload();
    if (!payload) {
      setBanner('Check the highlighted fields before saving.', 'client');
      syncDirtyUi();
      return;
    }

    saving = true;
    saveBtn.setAttribute('aria-busy', 'true');
    saveBtn.textContent = 'Saving\u2026';
    resetBtn.disabled = true;
    saveBtn.disabled = true;
    stateEl.textContent = 'Saving\u2026';
    stateEl.classList.remove('st-savebar__state--dirty');

    try {
      const updated = await ctx.api('/api/settings', {
        method: 'PUT',
        body: payload,
        signal: ctx.signal
      });
      if (!ctx.isCurrent()) return;
      const nextRaw = updated && typeof updated === 'object' && updated.budgets
        ? updated
        : { ...settings, ...payload };
      saved = toDraft(normalizeSettings(nextRaw));
      ctx.toast('Settings saved', 'good');
      await ctx.refresh();
    } catch (err) {
      if (!ctx.isCurrent() || (err && err.name === 'AbortError')) return;
      const message = err && typeof err.message === 'string' && err.message.trim()
        ? err.message.trim()
        : 'Could not save settings. Please try again.';
      setBanner(message, 'server');
    } finally {
      saving = false;
      if (saveBtn.isConnected) {
        saveBtn.removeAttribute('aria-busy');
        saveBtn.textContent = 'Save changes';
        syncDirtyUi();
      }
    }
  });

  syncBtn.addEventListener('click', async () => {
    if (syncing) return;
    syncing = true;
    syncBtn.disabled = true;
    syncBtn.setAttribute('aria-busy', 'true');
    syncLabel.textContent = 'Syncing\u2026';
    try {
      const res = await ctx.api('/api/sync', { method: 'POST', signal: ctx.signal });
      if (!ctx.isCurrent()) return;
      const st = res && res.status && typeof res.status === 'object' ? res.status : {};
      const src = st.source && typeof st.source === 'object' ? st.source : {};
      const led = st.ledger && typeof st.ledger === 'object' ? st.ledger : {};
      const syncErr = (typeof src.lastSyncError === 'string' && src.lastSyncError.trim())
        ? src.lastSyncError.trim()
        : (typeof src.error === 'string' && src.error.trim() ? src.error.trim() : '');
      if (src.readable === false) {
        ctx.toast(syncErr || 'Sync finished, but the source database is unavailable.', 'danger');
      } else {
        const records = numOrNull(led.records);
        ctx.toast(`Sync complete \u00b7 ${UI.fmtInt(records === null ? 0 : records)} responses`, 'good');
      }
      await ctx.refresh();
    } catch (err) {
      if (!ctx.isCurrent() || (err && err.name === 'AbortError')) return;
      const message = err && typeof err.message === 'string' && err.message.trim()
        ? err.message.trim()
        : 'Sync failed. Please try again.';
      ctx.toast(message, 'danger');
    } finally {
      syncing = false;
      if (syncBtn.isConnected) {
        syncBtn.disabled = false;
        syncBtn.removeAttribute('aria-busy');
        syncLabel.textContent = 'Sync now';
      }
    }
  });

  // Initialize live previews and button states.
  for (const def of BUDGET_DEFS) updateBudgetPreview(def.key);
  syncDirtyUi();
  return root;
}

export async function render(container, ctx) {
  let status = null;
  let settingsRaw = null;
  try {
    [status, settingsRaw] = await Promise.all([
      ctx.api('/api/status', { signal: ctx.signal }),
      ctx.api('/api/settings', { signal: ctx.signal })
    ]);
  } catch (err) {
    if (!ctx.isCurrent() || (err && err.name === 'AbortError')) return;
    container.replaceChildren(UI.errorState(err, () => ctx.refresh()));
    return;
  }
  if (!ctx.isCurrent()) return;
  if (!status || typeof status !== 'object') {
    container.replaceChildren(UI.errorState(new Error('The local server returned an empty status payload.'), () => ctx.refresh()));
    return;
  }
  const sourceSettings = settingsRaw && typeof settingsRaw === 'object'
    ? settingsRaw
    : (status.settings && typeof status.settings === 'object' ? status.settings : {});
  const settings = normalizeSettings(sourceSettings);
  const root = buildSettingsDom(status, settings, ctx);
  container.replaceChildren(root);
}

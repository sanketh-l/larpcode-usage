# UI Kit — LarpCode Usage (authoritative for all frontend work)

Read `PRODUCT.md`, `docs/surface-overview.md` and `CONTRACT.md` first. This file fixes tokens, classes, DOM ids and JS APIs so foundation, charts and page employees can build in parallel without touching each other's files.

Ownership (frontend subset of CONTRACT §1):

```
public/index.html                 core-eng
public/styles/tokens.css          tokens-eng
public/styles/base.css            tokens-eng
public/styles/shell.css           shellcss-eng
public/styles/charts.css          charts-eng
public/js/icons.js                core-eng
public/js/core.js                 core-eng
public/js/charts.js               charts-eng
public/assets/*                   assets-eng
public/styles/pages/<route>.css   page employee
public/js/pages/<route>.js        page employee
```

Never edit files outside your ownership. No web fonts, no CDNs, no external URLs, no emoji as icons, no frameworks, no build step.

---

## 1. Visual direction (pinned by the product brief)

Warm paper Claude-Code usage ledger. Three materials only:

1. **Paper** — warm ivory ground, lighter sheet cards, sand hairlines, deep ink type.
2. **Clay / orange** — the data accent. Dot-matrix calendar cells, bars, active nav, primary buttons, focus ring. Never decorative gradients.
3. **Indigo terminal slab** — ONE dark instrument panel for usage-window limits (`/usage`-style), deep indigo black with periwinkle bars. Reserved for usage windows; not for ordinary cards.

No purple gradients, no glassmorphism, no nested card shells, no exploded hero-metric templates, no emoji, no icon fonts. Native controls only. Icons are 1.6px-stroke SVGs from `icons.js`.

### 1.1 Design tokens (`tokens.css` defines exactly these names)

Light theme on `:root, [data-theme="light"]`; dark theme on `[data-theme="dark"]`.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#F3EFE5` | `#16130F` | App ground |
| `--paper-2` | `#EDE7DA` | `#1B1814` | Recessed ground / view gradient end |
| `--sheet` | `#FBF9F3` | `#201C17` | Card sheet |
| `--sheet-2` | `#F6F2E8` | `#26211B` | Hover / nested rows |
| `--tile` | `#ECE6D9` | `#2A251F` | Metric tiles |
| `--tile-2` | `#E4DCCC` | `#322C25` | Tile hover / chips |
| `--ink` | `#211D18` | `#F4EFE5` | Primary text |
| `--ink-2` | `#4A4339` | `#D6CDBF` | Secondary text |
| `--muted` | `#766D5F` | `#A79C8C` | Muted labels (AA on sheet: keep ≥4.5:1) |
| `--faint` | `#A59B8B` | `#7C7264` | Decorative only, never sole text info |
| `--line` | `#E2DACB` | `#352F28` | Hairline borders |
| `--line-strong` | `#CFC5B3` | `#4A4238` | Strong borders, inputs |
| `--clay-50` | `#FCEDE5` | `#2E1F18` | Soft clay bg |
| `--clay-100` | `#F9DDCF` | `#3B261C` | Soft clay bg 2 |
| `--clay-200` | `#F1C3AF` | `#5B3424` | Light clay |
| `--clay-300` | `#EBA184` | `#8A4A32` | Mid-light clay |
| `--clay-400` | `#DF8562` | `#BC6540` | Mid clay |
| `--clay-500` | `#D97757` | `#E0835F` | Signature clay accent |
| `--clay-600` | `#BC5A3C` | `#EE9A76` | Clay hover / text on paper |
| `--clay-700` | `#A6442A` | `#F4B79C` | Deep clay / clay text |
| `--clay-ink` | `#FFFFFF` | `#1B120D` | Text on `--clay-600`/`--clay-500` fills (light: white on #BC5A3C = 4.6:1; dark: dark ink) |
| `--heat-0` | `#E9E2D4` | `#29241E` | Dot matrix empty |
| `--heat-1` | `#F6D2C2` | `#4E2E21` | Dot level 1 |
| `--heat-2` | `#EFA98E` | `#7C412B` | Dot level 2 |
| `--heat-3` | `#DF7E5B` | `#B65C39` | Dot level 3 |
| `--heat-4` | `#A6442A` | `#EC9270` | Dot level 4 |
| `--indigo-950` | `#12141B` | `#0D0F15` | Terminal slab bg |
| `--indigo-900` | `#1A1D27` | `#141722` | Terminal slab raised |
| `--indigo-800` | `#262A3A` | `#1E2232` | Terminal border |
| `--indigo-300` | `#B5B9F2` | `#B9BDF5` | Periwinkle bar fill |
| `--indigo-200` | `#D5D8FA` | `#D5D8FA` | Terminal bright text |
| `--indigo-400` | `#8F95E6` | `#7F86DC` | Terminal accent / pace tick |
| `--indigo-muted` | `#8B90B4` | `#8B90B4` | Terminal secondary text |
| `--good` | `#2F7D4F` | `#6CC08D` | Success text/icon |
| `--good-bg` | `#E3F1E7` | `#1C2E22` | Success bg |
| `--warn` | `#9A6410` | `#E2B25A` | Warning text/icon |
| `--warn-bg` | `#F8ECD4` | `#332813` | Warning bg |
| `--danger` | `#B33A2B` | `#F08C7B` | Error text/icon |
| `--danger-bg` | `#F9E1DC` | `#36201C` | Error bg |
| `--info` | `#3F55A8` | `#9AA6EE` | Info text/icon |
| `--info-bg` | `#E6E9F8` | `#1F2540` | Info bg |

Non-color tokens:

```
--font-sans: "Segoe UI Variable Display", "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif;
--font-mono: "Cascadia Mono", "Cascadia Code", Consolas, "Courier New", ui-monospace, monospace;
--r-xs: 6px; --r-sm: 10px; --r-md: 14px; --r-lg: 18px; --r-xl: 24px; --r-pill: 999px;
--sp-1: 4px; --sp-2: 8px; --sp-3: 12px; --sp-4: 16px; --sp-5: 20px; --sp-6: 24px; --sp-7: 32px; --sp-8: 40px; --sp-9: 56px;
--shadow-sm: 0 1px 0 rgba(33,29,24,.04), 0 1px 3px rgba(33,29,24,.06);
--shadow-md: 0 2px 4px rgba(33,29,24,.05), 0 10px 28px -12px rgba(33,29,24,.18);
--shadow-pop: 0 24px 60px -16px rgba(12,10,8,.45);
--rail-w: 228px; --rail-w-collapsed: 76px; --topbar-h: 76px; --statusbar-h: 34px;
--ease-out: cubic-bezier(.22, 1, .36, 1); --dur-fast: 120ms; --dur: 200ms;
--focus-ring: 0 0 0 2px var(--paper), 0 0 0 4px var(--clay-500);
```

Dark theme overrides `--shadow-*` slightly stronger if needed. Every text/background pair used for real information must reach WCAG AA (4.5:1 normal, 3:1 large). `--clay-600` on `--sheet` light is for large text/accents; body-size clay text uses `--clay-700`.

Type scale (base.css): body 14px/1.5 `--font-sans`; `h1` 26px/700 -0.02em; `h2` 19px/700 -0.01em; `h3` 15px/650; `.eyebrow` 11px/700 uppercase tracking .09em `--muted`; `.display` 40px/700 -0.03em tabular; `.num` `font-variant-numeric: tabular-nums`; `.mono` `--font-mono` 12.5px.

### 1.2 Base classes (`base.css`, usable on every page)

- Layout: `.page-stack` (vertical flex, gap 20px), `.u-row` (flex align-center gap 8px), `.u-between` (flex justify-between align-center gap 12px), `.u-wrap`, `.u-grow`, `.u-gap-4/8/12/16/24`, `.u-hidden` (`display:none!important`), `.grid-2`, `.grid-3`, `.grid-4` (responsive auto-fit grids: 2 → minmax(300px,1fr); 3 → minmax(240px,1fr); 4 → minmax(190px,1fr)).
- Surfaces: `.card` (sheet, 1px `--line`, radius `--r-lg`, padding 20px, subtle `--shadow-sm`), `.card--flush` (padding 0, overflow hidden), `.card__head` (u-between, margin-bottom 14px), `.card__title` (h3), `.tile` (tile bg, radius `--r-md`, padding 14px 16px), `.dark-panel` (indigo-950 bg, indigo-800 border, radius `--r-lg`, color `--indigo-200`, padding 20px, mono-friendly) — use `.dark-panel` only for usage windows.
- Stats: `.stat` (tile), `.stat__label` (eyebrow), `.stat__value` (24px/700 tabular), `.stat__meta` (12px muted), `.stat-row` (grid auto-fit minmax(160px,1fr) gap 12px). Compact KPI strip = `.stat-row .stat`.
- Buttons: `.btn` (base: inline-flex center gap 8px, height 36px, padding 0 14px, radius `--r-sm`, border 1px `--line-strong`, bg `--sheet`, color `--ink`, font 13.5px/600, cursor pointer, transition), `.btn--primary` (bg `--clay-600`, border transparent, color `--clay-ink`; hover `--clay-500`? keep contrast: hover `--clay-700` in light via `filter: brightness(1.06)`; simplest: hover bg `--clay-600` + slight lift; define hover darkening with `color-mix`), `.btn--ghost` (transparent bg/border, hover `--tile`), `.btn--danger` (color `--danger`, border `--danger`), `.btn--sm` (height 30px, padding 0 10px, font 12.5px), `.btn--icon` (square 36px, padding 0; `.btn--sm.btn--icon` 30px), `.btn[disabled]`, `.btn[aria-pressed="true"]` (pressed look: bg `--clay-50`, border `--clay-500`, color `--clay-700`). Focus-visible uses `--focus-ring` on all interactive controls.
- Segmented control: `.seg` (inline-flex, bg `--tile`, padding 3px, radius `--r-sm`, gap 2px), `.seg__btn` (button: height 30px, padding 0 12px, radius 8px, font 12.5px/600, color `--muted`, transparent bg/border 0), `.seg__btn[aria-pressed="true"]` (bg `--sheet`, color `--ink`, `--shadow-sm`).
- Forms: `.field` (flex column gap 6px), `.field__label` (13px/600 `--ink-2`), `.field__hint` (12px `--muted`), `.field__error` (12px `--danger`), `.input`, `.select`, `.textarea` (height 36px, padding 0 10px, radius `--r-sm`, border 1px `--line-strong`, bg `--sheet`, color `--ink`, font inherit; focus ring), `.input--sm`/`.select--sm` (height 30px, font 12.5px). Checkbox/radio: native, accent-color `--clay-600`.
- Badges & chips: `.badge` (inline-flex, height 22px, padding 0 8px, radius `--r-pill`, font 11.5px/700, bg `--tile`, color `--ink-2`, white-space nowrap), modifiers `.badge--clay` (`--clay-50` / `--clay-700`), `.badge--indigo` (`--info-bg` / `--info`), `.badge--good`, `.badge--warn`, `.badge--danger`, `.badge--neutral`. `.chip` (like badge but button-like, height 26px, padding 0 9px, border 1px `--line`, bg `--sheet`, cursor default; `.chip--button` cursor pointer; `.chip--active` border `--clay-500`, bg `--clay-50`, color `--clay-700`). `.dot` (8px circle, `--muted`; `.dot--good`, `.dot--warn`, `.dot--danger`, `.dot--clay`).
- Tables: `.table-wrap` (overflow auto, border 1px `--line`, radius `--r-md`, bg `--sheet`), `.table` (width 100%, border-collapse collapse, font 13px), `.table th` (eyebrow-like, text-left, padding 10px 12px, color `--muted`, border-bottom 1px `--line`, bg `--sheet-2`, position sticky top 0 optional, white-space nowrap), `.table td` (padding 10px 12px, border-bottom 1px `--line`, vertical-align middle), `.table tr:last-child td` (border-bottom 0), `.table tbody tr.is-clickable` (cursor pointer, hover bg `--sheet-2`), `.table .num` (text-align right, tabular). `.table--compact td/th` padding 7px 10px.
- Lists: `.rows` (flex column), `.row` (flex align-center gap 12px, padding 10px 0, border-bottom 1px `--line`; last-child no border), `.row--button` (full-width button styling reset, hover bg `--sheet-2`, radius `--r-sm`, padding 10px 8px).
- States: `.empty` (centered, padding 36px 20px, dashed 1px `--line-strong` border, radius `--r-lg`, bg `--sheet-2`), `.empty__icon` (44px circle `--tile`, color `--muted`), `.empty__title` (15px/650), `.empty__msg` (13px `--muted`, max-width 46ch), `.error-state` (same as empty but `--danger-bg` tinted border, icon `--danger`), `.skeleton` (bg `--tile`, radius 8px, shimmer animation 1.4s linear infinite; disabled under `prefers-reduced-motion`), `.skeleton--text` (height 12px), `.skeleton--title` (height 20px, width 40%), `.skeleton--block` (height 100% min 80px).
- Misc: `.section-head` (u-between, margin-bottom 12px; h2 + optional actions), `.kicker`/`.eyebrow`, `.link` (color `--clay-700`, underline on hover, background none border 0 padding 0 cursor pointer font inherit), `.divider` (1px `--line`, margin 16px 0), `.truncate` (overflow hidden, text-overflow ellipsis, white-space nowrap, min-width 0), `.scroll-x` (overflow-x auto), `.sr-only`, `.legend` (flex wrap gap 12px; font 12px `--muted`), `.legend__swatch` (10px rounded 3px square inline-block), `.meter` (height 8px, bg `--tile`, radius pill, overflow hidden), `.meter__fill` (height 100%, bg `--clay-500`, radius pill), `.update-pulse` (badge button for pending updates), `.skip-link` (visually hidden until focused, fixed top-left z 200, bg `--ink`, color `--paper`, padding 8px 12px, radius `--r-sm`).
- Utilities: `.u-muted` (`color:--muted`), `.u-small` (12px), `.u-strong` (600), `.u-right` (text-align right), `.u-mt-8/12/16`, `.u-mb-8/12/16`, `.u-nowrap`.

### 1.3 Chart classes (`charts.css`, owned by charts-eng)

Charts build DOM with these classes; page CSS must not redefine them.

- `.chart` root wrapper (position relative, min-width 0). `.chart svg` display block, max-width 100%, overflow visible.
- Dot calendar: `.dot-cal`, `.dot-cal__scroll` (overflow-x auto), `.dot-cal__inner` (inline-block), `.dot-cal__months` (grid of week columns, height 16px, font 11px `--muted`, month labels absolutely placed or grid cells), `.dot-cal__body` (flex: weekday labels column + grid), `.dot-cal__weekdays` (grid rows 7, font 10.5px `--muted`, align center), `.dot-cal__grid` (display grid, grid-auto-flow column, grid-template-rows repeat(7, var(--cell)), gap var(--gap)), `.dot-cal__cell` (button reset, width/height var(--cell), radius 26%, background var(--heat-N), border 0, padding 0, cursor pointer; hover outline 2px `--ink`; `[data-level="0"]`..`[data-level="4"]`; `[data-level="-1"]` transparent, not-allowed; `[aria-pressed="true"]` box-shadow 0 0 0 2px var(--sheet), 0 0 0 4px var(--clay-700), z-index 1). Sizes: `--cell: 14px; --gap: 4px` desktop, 11px/3px under 1200px. Month label colors.
- Hour dots: `.hour-dots` (grid 24 columns gap 6px), `.hour-dots__cell` (button reset, aspect-ratio 1, width 100%, border-radius 30%, background var(--heat-N), border 0; pressed ring), `.hour-dots__labels` (grid 24 cols, font 10.5px `--muted`, text-align center). On narrow (<1100px) keep 24 columns but allow horizontal scroll `.hour-dots__scroll`.
- Heat grid: `.heat-grid` (grid with row-label column + `cols` columns, gap 4px, align center), `.heat-grid__rowlabel` (11px `--muted`, padding-right 6px, text-align right), `.heat-grid__colhead` (10.5px `--muted`, text-align center), `.heat-grid__cell` (button reset, aspect-ratio 1, min 12px, radius 26%, background var(--heat-N), border 0), pressed ring.
- Column chart: `.col-chart`, `.col-chart__plot` (flex align-end gap 2px, height set inline, border-bottom 1px `--line`, padding-top 6px), `.col-chart__bar` (button reset, flex 1 1 0, min-width 3px, max-width 28px, background `--clay-500`, border-radius 3px 3px 0 0, display flex, flex-direction column, justify-content flex-end, cursor default; hover background `--clay-600`; selected background `--clay-700`), `.col-chart__seg` (width 100%, min-height 1px), `.col-chart__labels` (flex gap 2px, font 10.5px `--muted`, margin-top 6px), `.col-chart__label` (flex 1 1 0, text-align center, white-space nowrap, overflow visible).
- Stacked bar: `.stacked` (width 100%, border-radius 6px, overflow hidden, display flex, gap 2px, background `--tile`), `.stacked__seg` (height 100%, min-width 2px, first radius left, last radius right).
- Bar rows: `.bar-rows` (flex column gap 10px), `.bar-row` (display grid, grid-template-columns minmax(90px, 34%) 1fr auto, gap 10px, align-items center, font 13px), `.bar-row--button` (button reset, width 100%, text-align left, padding 4px 6px, margin -4px -6px, radius 8px, hover bg `--sheet-2`), `.bar-row__label` (truncate, font-weight 550), `.bar-row__sub` (11.5px `--muted`), `.bar-row__track` (height 8px, bg `--tile`, radius pill, overflow hidden), `.bar-row__fill` (height 100%, border-radius pill, min-width 2px), `.bar-row__value` (font 12.5px/650 tabular, white-space nowrap, text-align right), `.bar-row__meta` (11.5px `--muted`).
- Line chart: `.line-chart`, `.line-chart__legend`, `.line-chart__grid` line stroke `--line`.
- Sparkline: `.sparkline`.
- Charts never rely on color alone: every mark has `title`/`aria-label` with the value.

---

## 2. Shell DOM — `public/index.html` (exact ids)

```html
<!doctype html>
<html lang="en" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>LarpCode Usage</title>
  <link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="styles/tokens.css">
  <link rel="stylesheet" href="styles/base.css">
  <link rel="stylesheet" href="styles/shell.css">
  <link rel="stylesheet" href="styles/charts.css">
  <link rel="stylesheet" href="styles/pages/overview.css">
  <link rel="stylesheet" href="styles/pages/usage.css">
  <link rel="stylesheet" href="styles/pages/activity.css">
  <link rel="stylesheet" href="styles/pages/sessions.css">
  <link rel="stylesheet" href="styles/pages/models.css">
  <link rel="stylesheet" href="styles/pages/tools.css">
  <link rel="stylesheet" href="styles/pages/records.css">
  <link rel="stylesheet" href="styles/pages/settings.css">
</head>
<body>
  <button type="button" id="skip-link" class="skip-link">Skip to main content</button>
  <div id="app" class="app">
    <aside id="rail" class="rail" aria-label="Primary navigation"></aside>
    <div class="shell">
      <header id="topbar" class="topbar"></header>
      <main id="view" class="view" tabindex="-1"></main>
      <footer id="statusbar" class="statusbar" aria-label="Ledger status"></footer>
    </div>
  </div>
  <div id="drawer-root" class="drawer-root" hidden></div>
  <div id="toasts" class="toasts" role="status" aria-live="polite"></div>
  <noscript><p style="padding:24px">LarpCode Usage needs JavaScript enabled.</p></noscript>
  <script type="module" src="js/core.js"></script>
</body>
</html>
```

Core renders inside: `#rail` (brand, 7 nav links in order overview, usage, activity, sessions, models, tools, records; footer with sync indicator + settings link), `#topbar` (left: `#page-title` h1 + `#page-subtitle`; right: `#topbar-actions` page slot, pending-update button when needed, `#refresh-btn` button with `icons.refresh` + label "Refresh", aria-label "Refresh usage data"), `#statusbar` (left: `.dot` + "LarpCode DB connected" / "Source unavailable — showing saved ledger", "Synced 2 min ago · 2,005 responses"; right: local time zone + "Local only"). `#rail` ends with bottom block: `.rail__sync` (small status line: dot + "Synced 2m ago" or "Source offline") and `.rail__link` to settings.

Nav links are `<a class="rail__link" href="#/overview" data-route="overview" aria-current="page">` with `icon` + `<span class="rail__link-label">`. Brand block `.rail__brand` with logo mark (inline SVG clay rounded-square with three dots/dot-grid; or `<img src="assets/logo.svg">`), wordmark "LarpCode" + small "Usage" label. Collapsed rail (≤1279px): only icons visible, label spans hidden, `title` attr present. At ≤900px rail becomes a horizontal top bar (brand compact + 8 icons, scrollable) and `.app` becomes single column.

`shell.css` owns `.app`, `.rail*`, `.shell`, `.topbar*`, `.view`, `.statusbar*`, `.drawer-root`, `.drawer*`, `.toasts`, `.toast*`, responsive breakpoints for shell, print hidden. Focus-visible ring, reduced-motion, and scrollbar styling go in base.css. Drawer markup (core renders, shell.css styles):

```html
<div class="drawer-root" id="drawer-root">           <!-- hidden attr toggled; overlay -->
  <div class="drawer-overlay" data-drawer-close></div>
  <aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title" tabindex="-1" style="--drawer-w: 440px">
    <header class="drawer__head">
      <div><p class="drawer__kicker"></p><h2 class="drawer__title" id="drawer-title"></h2><p class="drawer__subtitle"></p></div>
      <button class="btn btn--ghost btn--icon drawer__close" aria-label="Close panel">…× icon…</button>
    </header>
    <div class="drawer__body"></div>
  </aside>
</div>
```

Toast markup: `<div class="toast toast--good|warn|danger|neutral"><span class="toast__icon"></span><span class="toast__msg"></span></div>` auto-dismiss ~3.5s.

---

## 3. `public/js/core.js` — runtime contract

ES module, also the single entry script. It imports `icon` from `./icons.js` and stays self-contained otherwise. `charts.js` must NOT import `core.js`.

### 3.1 Manifest and routing

```js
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
```

- Hash format: `#/route?k=v&k2=v2`. Unknown/empty route → `overview` via `location.replace`. `document.documentElement.dataset.route = route`.
- On route change: abort previous page `AbortController`, call previously registered `onCleanup` callbacks, close drawer, clear page action slot, scroll `#view` to top, set topbar title/subtitle, update active nav (`aria-current="page"`), insert `skeleton('dashboard')` into `#view`, dynamically `import(new URL('./pages/' + route + '.js', import.meta.url).href)`, call `await page.render(view, ctx)`. Core catches render rejections (ignoring `AbortError`): if `ctx.isCurrent()` it replaces `#view` content with `errorState(err, () => ctx.refresh())`.
- `#view` gets `aria-busy="true"` while loading and `data-page-state="loading" | "ready" | "error"` for smoke tests/browser verification. `document.title = page.title + ' · LarpCode Usage'`.
- `navigate(route, params = {}, { replace = false } = {})`: serialize defined non-empty params; if target equals current hash, force re-render; use `location.replace('#/...')` when replace else `location.hash = ...`.
- `updateParams(partial, { replace = true } = {})`: merge into current route params (null/'' deletes key) and navigate if changed.
- `window.__larpcodeUsage = { navigate, refresh, getState, updateParams, version: '1.0.0' }`.

### 3.2 `ctx` object passed to `page.render(container, ctx)`

```js
ctx = {
  route,                    // 'records'
  params,                   // plain object of current hash params (strings)
  navigate(route, params, opts),   // see above
  updateParams(partial, opts),     // merges params into current route
  api(path, options),       // fetch wrapper; options: { method='GET', body, signal, headers }; returns parsed JSON; throws ApiError
  refresh(opts),            // opts { sync: false }; reloads /api/status (and POST /api/sync when sync), then re-renders active page
  getStatus(),              // full /api/status payload (cached in state.status; never null after boot unless offline)
  getSettings(),            // state.status.settings
  getRange(),               // shared range 'all' | '30d' | '7d' | 'today' (localStorage 'lcu.range', default 'all')
  setRange(range),          // persists + refreshes page
  openDrawer({ title, kicker = '', subtitle = '', content, width = 440, onClose }),   // content: HTMLElement | string(trusted HTML)
  closeDrawer(),
  toast(message, tone = 'neutral'),   // 'neutral' | 'good' | 'warn' | 'danger'
  previewTheme(theme),      // 'light' | 'dark' | 'system' — applies immediately (not saved)
  setActions(elementOrNull),// mount custom controls at the start of topbar right side (before pending chip + Refresh)
  setPageState(state),      // 'ready' | 'error' — pages normally don't need this; core sets it when render settles
  onCleanup(fn),            // register fn to run on unmount/re-render (clear timers, listeners on window/document)
  signal,                   // AbortSignal aborted on unmount/re-render — pass to ctx.api
  isCurrent()               // false once this render is stale
}
```

- Pages may be async. Resolve only after data is fetched and rendered. Fatal load failure: either render `UI.errorState(err, () => ctx.refresh())` yourself, or throw `ApiError` and core renders it. For background/auto refresh, page-local state (filters, search text) resets on re-render; keep drill-down state in URL params (`ctx.updateParams`) or localStorage keys prefixed `lcu.<page>.`.
- Core auto-refresh: every `settings.refreshSeconds` (min 5) it GETs `/api/status`. If `signature` changed: when drawer is closed and the focused element is not an input/select/textarea and no `.modal` open → silently re-render active page (not on `settings`); otherwise show `#pending-update` button (`.update-pulse`, label "New data · Refresh") in topbar; clicking calls `ctx.refresh()`. Manual `#refresh-btn` calls `ctx.refresh({ sync: true })` and uses `POST /api/sync`.
- Theme: `applyTheme(theme)` resolves `system` via `matchMedia('(prefers-color-scheme: dark)')` and sets `<html data-theme="light|dark">` + listens for system changes. On boot and after every status refresh, the saved `settings.theme` is applied (unless settings page is previewing).
- Global `[data-copy]` delegation: clicking any element with `data-copy="text"` copies to clipboard (navigator.clipboard with textarea fallback) and toasts "Copied".
- `ctx.api` prefixes nothing: pages pass full paths like `'/api/overview?range=30d'`. It sets `Accept: application/json`; for object `body` sends JSON with `Content-Type: application/json`. Non-2xx: parse `{error:{code,message}}` if possible and throw `ApiError(message, status, code)` (exported class, `.name='ApiError'`). Network failure → `ApiError('Cannot reach the local LarpCode Usage server.', 0, 'network')`.

### 3.3 Module exports (all importable via `import * as UI from '../core.js'`)

State/format:
- `fmtTokens(n)` → `0`, `950`, `12.3K`, `169.9M`, `1.2B` (1 decimal; trims `.0`); `fmtTokensFull(n)`/`fmtFull(n)` → grouped exact integer via `Intl.NumberFormat('en-US')`; `fmtInt(n)` alias; `fmtCost(n)` → `$0.00`, `<0.01` for tiny positive, grouped for ≥1000; `fmtPct(x, digits = 0)` → `'68%'`; `null/undefined/NaN → '—'`; `fmtMs(ms)` → `'820 ms'`, `'15.5 s'`, `'1m 02s'`, `'—'`; `fmtDuration(ms)` → `'2h 14m'` / `'14m'` / `'42s'` / `'—'`; `fmtDate(ms)` → `'Dec 27, 2026'`; `fmtDateShort(msOrKey)` → `'Dec 27'`; `fmtTime(ms)` → `'5:42 PM'`; `fmtDateTime(ms)` → `'Dec 27, 5:42 PM'`; `fmtRelative(ms, now=Date.now())` → `'just now'`, `'4m ago'`, `'3h ago'`, `'2d ago'`, `'—'`; `fmtCountdown(ms)` → `'3h 12m'`, `'12m 04s'`, `'45s'`, `'now'`, `'—'`; `fmtNumber(n)` = fmtInt; `pluralize(n, one, many?)`.
- Dates (local timezone, never `new Date('YYYY-MM-DD')` UTC parse): `isoDate(dateObjOrMs)` → `'YYYY-MM-DD'`, `todayKey()`, `parseDateKey('YYYY-MM-DD')` → local Date at 00:00, `addDaysKey(key, delta)` → key, `formatDateKey(key, { weekday = false, year = false } = {})` → `'Sat, Dec 27'` / `'Dec 27'`.
- `esc(value)` → HTML-escape `& < > " '`. `icon(name, size = 18, cls = '')` → SVG string (from `icons.js`; unknown name falls back to `'circle'`). `badge(text, tone = 'neutral')` → HTML string `<span class="badge badge--tone">escaped</span>` (tone in neutral|clay|indigo|good|warn|danger).
- `splitTokenMix(tokens)` → `[{ key:'input', label:'Input', value, tone:'clay' }, { key:'output', label:'Output', tone:'clay-deep' }, { key:'reasoning', label:'Reasoning', tone:'indigo-soft' }, { key:'cacheRead', label:'Cache read', tone:'clay-light' }, { key:'cacheWrite', label:'Cache write', tone:'neutral' }]` — pages pass result to `charts.stackedBar`.
- `toast(message, tone)`; `getState()`; `navigate(...)`; `refresh(...)`; `api(path, options)`; `ApiError`; `withParams(path, params)` (query string builder skipping null/undefined/''); `getJSON(path, params, signal)` → `api(withParams(path, params), { signal })`; `downloadUrl(path, params)` → same-origin URL string for `<a download>`.
- DOM builders returning HTMLElement (never use innerHTML on server data):
  - `skeleton(kind = 'cards')` — `'dashboard'` (hero blocks + tiles + table rows), `'cards'` (grid of 4 tile skeletons), `'table'` (header bar + 8 rows), `'detail'` (title + tiles + list), `'calendar'` (large block). Wrapped in `.skeleton-wrap` with `aria-hidden="true"`.
  - `emptyState({ icon = 'info', title, message = '', actionLabel = '', onAction = null })` → `.empty` element, icon rendered via `icon()`.
  - `errorState(err, onRetry)` → `.error-state` element with title "Couldn't load this view", message from `err.message`, Retry button calling `onRetry` (default `refresh()`).
  - `segmented({ options: [{ value, label, title? }], value, onChange, ariaLabel })` → `.seg` element (`role="group"`, `aria-label`), buttons `.seg__btn` with `aria-pressed="true|false"`, calls `onChange(value)` on click.
  - `rangeSegment(ctx, options?)` → `.seg` wired to `ctx.setRange`; default options `[{value:'all',label:'All time'},{value:'30d',label:'30 days'},{value:'7d',label:'7 days'},{value:'today',label:'Today'}]`.
  - `copyText(text)` → Promise<boolean>.
  - `clamp(n, min, max)`.

`onCleanup` and `signal` cover both re-render and navigation. Every page must remain usable when `ctx.getStatus().source.readable === false` (show a quiet banner: "LarpCode source is offline — showing the saved ledger" with link to Settings) — pages can check `ctx.getStatus().source`. Core also shows this in statusbar.

---

## 4. `public/js/icons.js`

ES module exporting `export const ICON_NAMES = [...]` and `export function icon(name, size = 18, cls = '')` returning an inline `<svg class="icon ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">…</svg>`.

Required names (all authored, geometric, consistent 24px grid, 1.6 stroke): `overview`, `usage`, `activity`, `sessions`, `models`, `tools`, `records`, `settings`, `refresh`, `sync`, `search`, `download`, `export`, `close`, `chevronRight`, `chevronLeft`, `chevronDown`, `chevronUp`, `arrowUp`, `arrowDown`, `arrowRight`, `arrowUpRight`, `arrowLeft`, `external`, `filter`, `sun`, `moon`, `monitor`, `alert`, `check`, `clock`, `zap`, `database`, `folder`, `bot`, `sparkles`, `plug`, `terminal`, `file`, `globe`, `code`, `copy`, `info`, `calendar`, `barChart`, `layers`, `hash`, `x`, `circle`, `sliders`, `list`, `grid`, `dot`. Unknown name returns `circle`.

---

## 5. `public/js/charts.js` + `charts.css`

Every function takes `(container, options)` — appends the chart to `container` (clearing is the caller's job) and **returns the created root HTMLElement**. Pure DOM/SVG, zero dependencies, theme-aware through CSS variables only. Never use `innerHTML` with unescaped strings; build with `document.createElement` / `createElementNS`. Tones map: `clay → var(--clay-500)`, `clay-light → var(--clay-200)`, `clay-mid → var(--clay-400)`, `clay-deep → var(--clay-700)`, `indigo → var(--indigo-300)`, `indigo-soft → var(--indigo-400)`, `good → var(--good)`, `warn → var(--warn)`, `danger → var(--danger)`, `neutral → var(--faint)`, `ink → var(--ink)`. Accept optional `tone` anywhere; default `clay`.

```js
// 1. Day dot-matrix calendar
dotCalendar(container, {
  days,                 // [{ date:'YYYY-MM-DD', total, records }] (sparse or contiguous; may be [])
  endDate = todayKey(), // grid columns = weeks (weekStart) from first activity week to week containing endDate; cap at `maxWeeks` most recent weeks
  selectedDate = null,
  onSelectDay = null,   // (dateKey) => void — if provided cells are buttons (cursor pointer), else divs with title
  weekStart = 1,        // 1 = Monday (labels Mon/Wed/Fri), 0 = Sunday
  maxWeeks = 53,
  ariaLabel = 'Daily activity calendar'
})
```
Grid: 7 rows × N week columns, Monday-first by default. Cells before the first activity week or after `endDate` are `data-level="-1"` (transparent, non-interactive, aria-hidden). Level 0 = no records/total; levels 1–4 computed from ratio `total / maxTotal` (ratio > 0 → at least 1; thresholds `.06`, `.22`, `.5`; if only one active day it gets level 4). Month labels row above (`Jan`, `Feb`, … shown at the column where the month starts; if month starts before first column show at col 0 for the first month). Weekday labels (Mon, Wed, Fri or Sun, Tue, Thu). Each active/empty cell has `title` = `"Sat, Dec 27, 2026 · 169.9M tokens · 2,005 responses"` (use compact token formatting internally) and `aria-label` same; `aria-pressed="true"` when selected. If zero active days: render the empty grid (4 weeks ending at `endDate`) with an overlay message via `.dot-cal__empty` "No activity recorded yet" (keep grid visible). Formatter: local helper, not imported from core.

```js
// 2. Hour-of-day dots (24 cells)
hourDots(container, { hours, selectedHour = null, onSelectHour = null, ariaLabel = 'Activity by hour of day' })
// hours: 24 entries [{ hour, total, records }] indexed 0..23 (fill missing with zeros)
```
Renders `.hour-dots` grid of 24 cells (levels from max using same thresholds; level 0 when total=0), each cell `title`/`aria-label`: `"17:00 — 1.2M tokens, 917 responses"`; labels row `00 03 06 09 12 15 18 21` (others blank). Cells are buttons when `onSelectHour` given.

```js
// 3. Generic rounded-square heat grid (weekday × hour, etc.)
heatGrid(container, { cells, rows, cols, selectedKey = null, onSelect = null, ariaLabel = 'Heat map' })
// rows: [{ key, label }]; cols: [{ key, label }]; cells: [{ row, col, value, records, title, key? }]
```
Renders header row (col labels, thinned automatically if > 12: show every 2nd/3rd) + row labels + cells. Level from max value (same thresholds; value 0 → 0). Each cell `title` defaults to `label` or `${row.label} ${col.label} — ${value} tokens, ${records} responses`; `data-key`; `aria-pressed` when selected; buttons when `onSelect`. Missing cells render level 0.

```js
// 4. Vertical column chart
columnChart(container, {
  items,                 // [{ key, label, value, title?, segments?: [{ value, tone }] }]
  height = 180,          // px plot height
  formatValue = default, // for labels/titles
  onSelect = null, selectedKey = null, ariaLabel = 'Column chart'
})
```
Bars proportional to max value (min visible height 2px for value>0; value 0 → 1px nub). If `segments` present, stack them (used for multi-model daily stacks); otherwise single clay segment. Thin x labels: when > 14 items show at most ~8 evenly spaced labels (first + last always). Each bar has `title` and `aria-label` = item.title or `${label}: ${formatValue(value)}`; bars are buttons when `onSelect`. Empty items → small empty message `.chart__empty` "No data in this range".

```js
// 5. Stacked horizontal bar
stackedBar(container, { segments, height = 12, showLegend = true, formatValue = default, ariaLabel = 'Composition' })
// segments: [{ label, value, tone }] — zero values are skipped in the bar but kept in legend as 0 only if all others are zero? Simpler: skip zero segments everywhere; if all zero show `.stacked` empty track only.
```
Returns `.chart.stacked-wrap` containing `.stacked` (role="img", aria-label listing segment summaries) + `.legend` with swatch + label + value/share when `showLegend`. Share = value / sum.

```js
// 6. Horizontal bar rows (accessible list-like bars)
barRows(container, { items, formatValue = default, max = null, emptyMessage = 'No data yet' })
// items: [{ id?, label, sublabel?, value, share?, meta?, tone?, title?, onClick? }]
```
Each row: `.bar-row` grid: label (+ optional sublabel under it) | `.bar-row__track > .bar-row__fill` (width = value/max*100%, min 1.5% when value>0) | right column with formatted value (+ optional meta in `.bar-row__meta` under, e.g. "34% · 412 responses"). If `onClick`, row is a `<button class="bar-row bar-row--button">`; otherwise `<div>`. `title` attr with full info. Rows sorted as given. Empty → `.chart__empty`.

```js
// 7. Line chart (multi-series)
lineChart(container, { series, xLabels, height = 180, yFormat = default, showArea = true, ariaLabel = 'Line chart' })
// series: [{ name, tone, points: [number|null] }] — all series same length as xLabels
```
SVG with 3 horizontal grid lines, polyline/path per series, optional soft area for single series (fill `color-mix(in srgb, var(--clay-500) 12%, transparent)`), dot markers when ≤ 40 points with `<title>` tooltips, legend when > 1 series. X labels thinned (first/last + ~5). Y max label at top-left. Handles all-zero/null gracefully (flat baseline).

```js
// 8. Sparkline
sparkline(container, { values, width = 120, height = 32, tone = 'clay', ariaLabel = 'Trend' })
```
Tiny SVG polyline with optional faint area; flat line when constant; empty values renders empty span.

All charts: no external fonts inside SVG except inherited `font-family: inherit; font-size: 11px`. Use `textContent`/`setAttribute` only. Respect `prefers-reduced-motion` (charts themselves static; no animations needed beyond CSS hover).

---

## 6. Page modules — contract and briefs

Each page owns exactly two files: `public/js/pages/<route>.js` and `public/styles/pages/<route>.css`. CSS is linked in `index.html` already (no page needs to edit `index.html`). Prefix page-specific classes (`.ov-`, `.us-`, `.ac-`, `.se-`, `.mo-`, `.tl-`, `.rc-`, `.st-`). Use only tokens from `tokens.css` (no raw hex colors in page CSS except `transparent`/`currentColor`; use `color-mix()` against tokens when a tint is needed). Never redefine base/chart classes.

### 6.1 Shared page rules

- Module shape: `import * as UI from '../core.js'; import * as Charts from '../charts.js'; export async function render(container, ctx) { ... }`. No other page imports. No global leaks.
- `render` may be `async`. Await every fetch, then replace `container` children. Pass `{ signal: ctx.signal }` to `ctx.api`. Guard after awaits with `if (!ctx.isCurrent()) return;`. Fatal fetch error → throw (core renders error state + Retry) or render `UI.errorState(err, () => ctx.refresh())`; partial failures render `.error-state` inline with a Retry button for that section only.
- Every page sets a `.page-stack` root. Use `UI.skeleton` while fetching sections. Use `UI.emptyState` for zero-data states with a real explanation (e.g. "No responses match these filters — clear a filter or widen the range.").
- Offline banner: when `ctx.getStatus().source.readable === false`, prepend `<div class="banner banner--warn" role="status">` + `UI.icon('alert', 16)` + text "LarpCode source is offline — showing the saved ledger." + `<button class="link" data-open-settings>Open Settings</button>`. (`.banner` is defined in base.css: flex row, gap 10px, padding 10px 14px, radius `--r-md`, border 1px solid `--line`, bg `--warn-bg`, font 13px; `.banner--info` uses `--info-bg`; `.banner--danger` uses `--danger-bg`.)
- Escaping: any dynamic value injected via template literal into `innerHTML` must pass through `UI.esc()`. Prefer building nodes with `document.createElement` for interactive rows.
- Numbers: compact `UI.fmtTokens` for display with `title="${UI.fmtTokensFull(n)} tokens"` on the element; cost `UI.fmtCost`; durations `UI.fmtMs`; relative times `UI.fmtRelative`; exact dates `UI.fmtDate`/`UI.fmtDateTime`; date keys via `UI.formatDateKey`; nulls render as `—`.
- Interactivity: real `<button>`s for actions, `<a href="#/...">` or `ctx.navigate(...)` for navigation, tables with `<thead><th scope="col">`, row click via `tabindex="0"` + `role="button"`/keydown Enter+Space when a row is clickable. No clickable `<div>` without keyboard handling. Focus ring is global (`:focus-visible`).
- Topbar actions: call `ctx.setActions(element)` during render to mount page controls (range segment, period segment, search, export). Core clears the slot on every re-render; re-mount on each render.
- URL params: use `ctx.updateParams({...}, { replace: true })` for drill-down state that must survive refresh/back (selected day, selected session, record drawer). Local UI state (search text while typing, sort) can be plain variables or `localStorage` under `lcu.<page>.*`.
- Cleanup: debounce timers or window/document listeners → register with `ctx.onCleanup(() => ...)` or pass `ctx.signal` to `addEventListener`.
- Responsive: at 1024×768 and 820×1180 there is zero horizontal page overflow (tables scroll inside `.table-wrap`). At ≤1100px the rail is icon-only (~76px); at ≤900px it becomes a horizontal top strip, so page top content must not assume a tall viewport.
- Accessibility: WCAG AA contrast, visible labels for all inputs (or `aria-label`), `aria-pressed` on toggles, `aria-live="polite"` on result counts that update dynamically, `title` tooltips also reachable by focus (pair `title` with visible text/aria-label).
- No fake numbers, no lorem ipsum, no emoji. Empty states must explain what will appear here.

### 6.2 `overview` — `overview.js` / `overview.css` (agent prefix `.ov-`)

APIs: `GET /api/overview?range=${ctx.range}`; day drawer loads `GET /api/activity/day?date=YYYY-MM-DD`. Topbar action: `UI.rangeSegment(ctx)`.

**First viewport (1440×900, viewport ≈ 1212×760 after rail/topbar/statusbar; must fit the hero band without scrolling past it):**
1. `.ov-hero` grid: left `minmax(0, 1.62fr)`, right `minmax(300px, 1fr)`, gap 20px; stacks to one column under 1100px content width (`@media (max-width: 1280px)`).
2. **Left — calendar card** (`.card.ov-calendar`): top line = eyebrow "Activity" + range label right; headline row = giant token figure `${fmtTokens(totals.tokens.total)}` (`.display`, `title` exact) + "tokens across N responses" and a compact inline mix (`stackedBar` of token buckets, height 8, no legend); streak strip: `Current streak N days` · `Longest streak N days` · `N active days`; then `Charts.dotCalendar(calHost, { days: activity.days, endDate: activity.lastDate ?? todayKey(), onSelectDay })`; footer row: legend "Less [5 heat squares] More" + button link "Open Activity →" (`ctx.navigate('activity')`). Clicking a day opens the **day drawer** (title = formatted date, kicker "Day detail"): totals (tokens, responses, sessions, prompts, errors, tool calls, cost), token mix bar, lists for models / agents / tools (barRows, compact), sessions list (title, agent, tokens — click navigates to `sessions` with `{session:id}`), footer buttons "View records for this day" (`ctx.navigate('records', { date })`) and "Open in Activity" (`ctx.navigate('activity', { date })`). Drawer shows `UI.skeleton('detail')` while loading, inline error + retry on failure.
3. **Right column** (`.ov-side`, flex column gap 16px):
   - **Usage slab** (`Charts` not needed; build DOM): `.dark-panel.ov-usage` with mono prompt line `larpcode › /usage` (`.ov-usage__prompt`, small, `--indigo-muted`), then rows for `windows.session`, `windows.week`, and `windows.day` (day row only when `settings.budgets.dailyTokens > 0`, else omit). Each row: label ("Current session" / "Current week" / "Today" with sub "5-hour window" / "Resets Mon 00:00" derived from settings or "Daily"), big `pct` (e.g. `42%`) or "No limit" when budget is 0, periwinkle bar (track `--indigo-800`, fill `--indigo-300`, width = min(pct, 100)%, plus elapsed tick at elapsedPct when active), detail line `used of budget tokens` (compact, exact in `title`), reset countdown (`Resets in 3h 12m` via `fmtCountdown(resetsAt - now)`), pace delta (`+6% ahead of pace` / `−3% behind pace` / `On pace`). Inactive session row: muted "No active session window" with 0%. Footer note: "Local watch limits — LarpCode exposes no plan ceiling. Adjust in Settings." with a link button.
   - **Three tiles** (`.ov-mini` grid 3 columns, gap 12px; 1 col under 420px): Active days (value + "of N-day span"), Peak hour (`17:00` → formatted `5–6 PM` or "17:00" mono, meta tokens), Favorite model (short model name, meta `N% share · N responses`), each from `totals`.
4. **Below the fold** (still crisp, not filler):
   - **KPI strip** `.stat-row`: Total tokens (with exact + bucket mix), Responses, Sessions (root/subagent breakdown in meta), Prompts, Tool calls, Errors (rate), Avg response, Median response, Avg TTFT, Output speed (`outputTps`, "tok/s"), Cache hit rate, Recorded cost, Longest session. 14 tiles max, compact.
   - **Attribution grid** `.ov-attr` (2 columns desktop): Models card (stackedBar segments from `attribution.models` top 5 + "Other" by tone cycle, legend; top 5 barRows via `Charts.barRows` with share/meta), Superagents card (barRows `main` vs `subagent` + note "Subagent sessions are child sessions spawned by a root session"), Agents card (barRows by agent), Projects card (barRows by project label with sessions meta, `title` = path).
   - **Daily usage card**: `Charts.columnChart` of `series.daily` totals (label = short date, title = full date + tokens + records), height 150; if `series.daily` is empty → `UI.emptyState` with action "Open Records" or just message. For `today` range show note.
   - **Insights card**: list from `insights[]` — tone dot/icon + title (600) + detail. Neutral/good/warn styling via `--ink-2`/`--good`/`--warn`. If empty, hide the card.
- Empty state: if `totals.records === 0` → keep the hero with zeroed figures/empty calendar? Show full-page `UI.emptyState({ icon:'activity', title:'No LarpCode usage recorded yet', message:'Once LarpCode writes assistant responses to its local database, they will appear here after the next sync.', actionLabel:'Open Settings', onAction: () => ctx.navigate('settings') })` plus the usage slab above it (still useful) — plus a "Sync now" button calling `ctx.refresh({ sync: true })`.

### 6.3 `usage` — `usage.js` / `usage.css` (prefix `.us-`)

API: `GET /api/usage?period=${period}` with `period` from URL param `period` (`24h` default | `7d` | `all`). Topbar actions: period `UI.segmented` labeled "Usage period" (Last 24 hours / 7 days / All time) → `ctx.updateParams({ period })` (or default removed). Also an export button group? Not needed.

Sections:
1. `.dark-panel.us-limits` — full-width terminal slab. Header: mono `larpcode › /usage` + title "Local watch limits" + right meta "Updated {fmtRelative(now)}". Body: 3 columns (1 col < 1024px) for `limits.session`, `limits.week`, `limits.day`:
   - Top row: label (`Current session` / `Current week` / `Today`) + big `pct` (`42%` / `No limit` when budget 0).
   - Periwinkle bar with elapsed tick (`.us-bar`, `.us-bar__fill`, `.us-bar__tick` positioned at elapsedPct when active & budget > 0), height 10px.
   - lines: `{used} of {budget} tokens` (compact; exact in title), `Resets in {countdown}` (or "Window ended" when inactive/expired), `{burnPerHour} tok/hr burn · projected {projected}` when active, pace badge (`+N% ahead of pace` warn tone, `−N% behind pace` good tone, `On pace`, or "No active window" muted). Exhaustion warning when `exhaustsAt` set: "At this pace the limit is reached in {fmtCountdown(exhaustsAt - now)}".
   - Footer: note "Local watch limits are yours to set — LarpCode exposes no plan ceiling locally. 0 = no limit." + button "Adjust budgets" → `ctx.navigate('settings')`.
2. **Period summary tiles** `.stat-row`: Total tokens in period (`totalTokens`), Responses (sum of categories? use records count from attribution? Not directly present — use `requests` sum? Prefer deriving from `windows`/`attribution` carefully: use `totalTokens`, `recordedCost`; "Top driver" from attribution.categories max share with label; "Top tool" from topTools[0]; "Top model" from attribution.models[0]). Only use real fields in the response. Note the period text ("Last 24 hours", "Last 7 days", "All time").
3. **Where tokens went** card: `attribution.categories` (Subagents, Skills, MCP tools, Other responses) as `Charts.barRows` with share + records meta and a footnote: "Categories can overlap: a subagent response that calls an MCP tool counts in both." Plus three cards: Models, Agents, Projects (`barRows`, share labels). Top tools card: `topTools` rows (name, calls/records meta, tokens value, share bar).
4. **5-hour windows** card: table of `windows` (newest first) — columns: Window (e.g. `Dec 27 · 4:10 PM – 9:10 PM` local), Status (Active badge or relative end), Responses, Sessions (with root count), Top model, Tokens (formatted + tiny share bar relative to max window). Show first 10, "Show all N windows" button toggles the rest. Clicking a row opens a drawer: window time range, tokens/requests/sessions/root sessions, models barRows, agents barRows. Empty → `UI.emptyState` "No 5-hour windows yet".
5. **Weekly buckets** card: barRows or column chart of `weeks` (newest last for chronological reading, label = week start date `MMM d`), active badge, requests, top model; click not required. If empty → small empty message.
6. **Insights** card if `insights.length`.
- Empty ledger: limits panel + summary zeros + empty state below ("No responses in this period" with "Show all time" button when period !== all).
- Loading/error states as in 6.1.

### 6.4 `activity` — `activity.js` / `activity.css` (prefix `.ac-`)

APIs: `GET /api/activity`; selected day `GET /api/activity/day?date=YYYY-MM-DD`. URL param `date` = selected day (default: today if it has records, else busiest day, else today). Changing day calls `ctx.updateParams({ date }, { replace: true })` (full re-render, OK) OR update sections in place — implement in-place update preferred so the calendar doesn't jump; still keep `date` in URL. Topbar actions: "Export day CSV" button (when a day selected → link to `/api/export?type=records&date=...&format=csv`) and maybe nothing else.

Sections:
1. `.stat-row`: Total tokens (all-time, exact title), Responses, Sessions, Prompts, Active days (of spanDays), Current streak, Longest streak, Busiest day (date short + tokens meta), Busiest hour (`17:00` + tokens meta), Busiest weekday (name + tokens meta), Tool calls, Errors, Recorded cost.
2. **Calendar card**: head "Activity calendar" + legend Less→More + hint "Select a day to inspect it". `Charts.dotCalendar` large (`days: api.daily`, `endDate: streaks.lastDate ?? todayKey()`, `selectedDate`, `onSelectDay`). Month labels visible.
3. **Rhythm grid** (2 columns desktop, 1 under 1024px):
   - "Hours on {selected date}" card: `Charts.hourDots` using selected day's `hourly` (24 entries); clicking an hour navigates to `records` with `{ date, hour? }` — only if records supports hour; it does not, so clicking an hour just highlights it locally and shows text "N responses · tokens" in card meta (do not navigate).
   - "Weekday × hour — all time" card: `Charts.heatGrid` with rows Sun..Sat (weekday 0..6), cols 0..23 labeled every 3h (12a, 3a, 6a…), cells from `weekdayHour` (value = total, records), selectedKey none; click optional (no-op or highlight). Provide summary line "Busiest slot: Sat 17:00 · 9.2M tokens". Scrolls horizontally on narrow screens inside `.scroll-x`.
4. **Selected day detail** card (`.card`): header = formatted long date (e.g. "Saturday, December 27, 2026") + badge "Today" when today + actions: "View records" button (`ctx.navigate('records', { date })`), "Export CSV"/"Export JSON" links for this day (`/api/export?type=records&date=...&format=csv|json`, `download` attr). Body: day totals tiles (tokens, responses, sessions, prompts, tool calls, errors, cost, recorded token mix stackedBar), then a 2-col grid: top models / top agents / top projects / top tools (barRows; tools by calls, value label `${calls} calls`, meta tokens) and "Sessions that day" table (title, agent + subagent badge, project, responses, tokens, time range; row click → `ctx.navigate('sessions', { session: id })`). If day has zero records: inline `UI.emptyState` "Nothing recorded on this day" with button "Jump to busiest day" (when peaks.busiestDay exists).
5. Whole-history empty: calendar card shows its built-in empty grid; detail card replaced by `UI.emptyState({ icon:'calendar', title:'No activity yet', message:'...' , actionLabel:'Sync now', onAction: () => ctx.refresh({ sync: true }) })`.

### 6.5 `sessions` — `sessions.js` / `sessions.css` (prefix `.se-`)

APIs: list `GET /api/sessions?range=&q=&sort=&filter=&project=`; detail `GET /api/sessions/:id`. URL params: `session` (detail view), optional `filter`, `sort`, `q`, `project` may stay local state. Topbar action: `UI.rangeSegment(ctx)` in list view (in detail view show a "Back to sessions" button instead, or keep range hidden).

**List view:**
- Controls row (in page, `.se-controls`): search input (placeholder "Search title, session ID, agent, model, project…", debounced 250ms, `aria-label="Search sessions"`), filter `UI.segmented` All / Root / Subagents, project `<select class="select">` (built from a separate once-per-render fetch `GET /api/sessions?range=all&filter=all` projects map so options stay stable; option value = projectId, label = project, plus "All projects"), sort `<select>` (Recent, Tokens, Duration, Responses, Prompts, Errors, Title). Result count line `aria-live="polite"`: "N sessions · root + subagent breakdown".
- Table `.table-wrap > table.table`: columns: Session (title or "Untitled session" + badges: `Subagent`/`Root`, `Active` if active, archived; sub-line mono session id truncated; subagent rows indented slightly with a `↳`-like icon `chevronRight` or left border, not emoji), Project, Started (`fmtDateTime(startedAt ?? createdAt)`), Responses, Prompts, Tokens (formatted, title exact, + subtle share `.meter` relative to max total), Errors (danger badge when >0 else `—`), Tools. Row click/Enter → `ctx.navigate('sessions', { session: id })`.
- State sync: changing controls updates local state and reloads the list section only (keep search focus). If `q`/`sort`/`filter`/`project` exist in URL params on load, initialize from them; optionally write back with `ctx.updateParams(..., { replace: true })` on change (preferred so back/forward works; full re-render is acceptable if focus is restored to the search input).
- Empty results: `UI.emptyState` with "Clear filters" action. Zero sessions overall: explain sessions appear after first sync.

**Detail view (`?session=<id>`):**
- Load `GET /api/sessions/${encodeURIComponent(id)}`. On `ApiError` 404 → `UI.emptyState({ icon:'search', title:'Session not found', message:'It may not be in the ledger yet.', actionLabel:'Back to sessions', onAction: () => ctx.navigate('sessions') })`.
- Header: back button "All sessions" (`ctx.navigate('sessions')`), title (or "Untitled session"), badges (Subagent/Root, Archived, Active), mono id + copy button (`data-copy`), project label + path (title). Parent link if `parent` ("Parent: {title}") → navigate. Children section if `session.children.length`: cards or compact table (title, agent, tokens, responses, click → navigate).
- Totals `.stat-row`: Total tokens (+ exact), Responses, Prompts, Recorded cost, Errors, Tool calls, Avg response, Cache hit (from totals.tokens), Duration (endedAt-startedAt), Started (`fmtDateTime`). Token mix `Charts.stackedBar` (5 buckets; legend with values).
- Breakdown grid: Models, Agents, Tools (`barRows`; tools by calls, value `${calls} calls`).
- **Turn timeline**: chronological merge of `records` and `promptTimes` (ms). Render as a vertical list `.se-turns`: prompt markers = quiet separator row "Prompt sent · {fmtTime(t)}" (NO prompt text exists — never invent); response rows = button-like cards showing: index number (`#12`), time (`fmtTime(createdAt)`), model (mono, variant badge when ≠ 'default'), agent chip, tokens total (formatted + exact title) + mini 5-bucket stacked bar, output tokens, duration (`fmtMs`), TTFT, output speed (`N tok/s`), tools as chips with category icon + status dot (warn/danger for error/running), finish badge (stop/tool-calls → neutral, length → warn, error → danger), error type badge when `hasError`. Clicking a response opens the **record drawer**: full details — ids (copyable), timestamps (created/completed/first token), durations, model/provider/variant, agent, finish + error type, all 5 token buckets + total, cost, output speed, tools list (name, status, category), footer buttons "Open in Records" (`ctx.navigate('records', { session: sessionId, record: record.id })`), "Export this session as CSV" link (`/api/export?type=records&session=${id}&format=csv`). Prompt markers from `promptTimes` only (timestamps).
- If records empty: inline empty state "No assistant responses recorded for this session yet" + button "Open in Records" if session has any.

### 6.6 `models` — `models.js` / `models.css` (prefix `.mo-`)

API: `GET /api/models?range=${ctx.range}`. Topbar action: `UI.rangeSegment(ctx)`.

Sections:
1. `.stat-row`: Total tokens (range), Responses, Sessions (distinct — use sum? not in response: use models[0]? No — show "Models" count, "Error responses" = totals.errors, "Recorded cost" = totals.cost, "Cache hit rate" = tokenMix.cacheRead / sum(tokenMix) formatted pct, "Tokens from cache" = tokenMix.cacheRead). Only use fields present.
2. **Token mix** card: `Charts.stackedBar(splitTokenMix(totals.tokens), { height: 14, showLegend: true })` + caption "Total tokens = input + output + reasoning + cache read + cache write. Cache reads dominate agentic coding sessions." (only neutral phrasing, no hard-coded claims beyond math).
3. **Models** card: list/table of `models[]` (sorted tokens desc; allow client sort select: Tokens / Responses / Cache hit / Speed). Each model block: header row = model id (mono, `title` provider), provider badge, share bar + share pct, total tokens (formatted, exact title); sub-metrics line: responses, sessions, avg duration, avg TTFT, output tok/s, cache hit rate, first seen → last seen, recorded cost; variants chips (`variant · total · share%`); token mix mini stackedBar (from `tokens`). Use cards (`.mo-model`) stacked in a grid or list — not an oversized table. If models empty → `UI.emptyState`.
4. **Two-column grid**: "By agent" table (agent, tokens + share bar, responses, sessions, avg duration, avg TTFT, output tok/s, errors) and "By variant" card (`barRows` from `byVariant`: label `variant` (+ model id sublabel? byVariant rows have id + variant — label = variant, sublabel = model id, value total, share), plus "Finish reasons" `barRows` (label finish, meta `${count} responses · ${errors} errors`, value formatted `${count}` or total tokens; use count as value and meta tokens). Empty → chart empty message.
5. **Daily by model** card: `Charts.columnChart` over `dailyByModel` with `segments` per model (top 6 models by range total get tones clay, clay-mid, clay-light, clay-deep, indigo-soft, neutral + "Other"), `label` = short date, `title` = date + total + per-model breakdown; legend under chart (model → swatch). If all zeros → empty message. Height 170.
- Loading/error/empty via 6.1. Offline banner.

### 6.7 `tools` — `tools.js` / `tools.css` (prefix `.tl-`) — "Agents & Tools"

API: `GET /api/tools?range=${ctx.range}`. Topbar action: `UI.rangeSegment(ctx)`.

Sections:
1. `.stat-row`: Tool calls, Responses (all in range), Responses with tools, Avg tools per response (`avgToolsPerRecord`, 2 decimals), Errors.
2. **Tools** card (main table `.table-wrap`): columns Tool (icon by category + mono name), Category badge, Calls (formatted + share bar `shareCalls`), Tokens (formatted + share `shareTokens`), Responses, Sessions, Errors (danger badge when >0), Running (warn badge when >0). Sort select: Calls / Tokens / Errors. Default calls desc. Empty → `UI.emptyState({ icon:'tools', title:'No tool calls in this range', ... })`.
3. **Grid 2 col**: "Categories" card (`barRows` from `categories`: label = pretty category name — shell→Shell, files→Files, agents→Agents, skills→Skills, web→Web, code→Code execution, mcp→MCP, other→Other — value calls, meta share pct) and "Daily tool calls" card (`Charts.columnChart` from `dailyCalls`, value = calls, title includes errors, height 150; empty message if all zero).
4. **Agents** card: table or cards from `agents[]`: Agent, Tokens (share bar + pct), Responses, Sessions, Avg duration, Avg TTFT, Output tok/s, Tools per response, Errors. (All fields exist.)
5. **Main vs subagent** card: `superagents[]` — two rows (main / subagent) with share bar, total tokens, responses, share, sessions, avg duration, output tok/s, tools per response. Explain: "Main = root-session responses; Subagent = responses in child sessions spawned by `subagent`/`task` tools." If empty → message.
6. **Skills & MCP tools** grid 2 col: "Skills invoked" (`skills[]`: name, calls, tokens, responses; link each name to nothing special, just text) and "MCP tools" (`mcp[]`: same columns). Empty sub-states: "No skill tool calls in this range" / "No MCP tool calls in this range" (plain muted paragraph, not big empty boxes).
- Loading/error/empty via 6.1. Offline banner.

### 6.8 `records` — `records.js` / `records.css` (prefix `.rc-`)

API: `GET /api/records?...`; exports via `/api/export?...` (plain `<a class="btn" href="..." download>` links). URL params (read + write via `ctx.updateParams(..., { replace: true })`): `session`, `date`, `record` (open drawer for record id), and optionally `q`. All other filters local state (reset on re-render is OK, but keep them in the query URL so Export links and refresh preserve them — preferred: keep full filter state in URL params: `range,date,q,agent,project,model,finish,errors,session,sort,dir,page,pageSize,record`). If URL params exist on load, initialize from them; invalid values fall back to defaults. Changing any filter resets `page` to 1 and removes `record`. Use `ctx.updateParams` and let the page re-render (restore focus to search input after render if it was the active filter, with `ctx.onCleanup` not needed).

Layout:
1. **Filter bar** `.card.rc-filters`: row 1 = search input (grow, placeholder "Search id, session, project, agent, model, finish, tool…", `aria-label="Search records"`), date input (`type="date"`, `aria-label="Exact day"`, with clear button when set), agent select, project select, model select, finish select (options from `facets`), errors-only toggle (`.chip--button` or checkbox "Errors only"), sort select, dir toggle button (arrow up/down, aria-label "Sort direction"), page size select (25/50/100/200), "Reset" ghost button. Active `session` filter → removable chip "Session: {sessionTitle or id} ×" that clears `session` (and `record`). Facets come from the response, so build filter bar after first fetch (or keep selects populated from previous response). Facet options include counts, e.g. `deepseek-v4.1-flash-free (2,005)`; "All" option first. Filters apply via `ctx.updateParams` (debounce search 300ms; selects immediate).
2. **Summary line**: "N responses match · X tokens · Y errors · avg response Z ms" + Export buttons right: "Export CSV" and "Export JSON" (links with current filters minus page/pageSize/sort/dir/record, `type=records`), and ghost links "Daily CSV" (`type=daily&format=csv&range=...`), "Sessions CSV" (`type=sessions&format=csv&range=...`).
3. **Table** `.table-wrap > table.table.rc-table`: columns: Time (`fmtDateTime` + title full ISO), Session (title truncated + mono id small; click → `sessions?session=`; subagent badge "Sub"), Agent (agent + "sessionAgent" in title), Model (mono, variant badge), Tokens (formatted, exact title, tiny `.meter` share of max on page + 5-bucket mini stacked bar via CSS flex segments using tokens), Output (output+reasoning formatted), Duration, TTFT, Tools (chips up to 3 + "+N", each chip title = name · status), Finish (badge; error type when hasError). Row click / Enter → open record drawer and set `record` param? Prefer drawer opens immediately without page re-render, and update URL via history.replaceState-free approach: call `ctx.updateParams({ record: id }, { replace: true })` would re-render and auto-open drawer via param — acceptable but slower; simplest robust: open drawer directly, do NOT re-render; if page loads with `record` param, after data fetch find the record (add `q` fallback? No: fetch `/api/records?...&pageSize=1&q=<recordId>` if not on current page, or just attempt current page) and open drawer. Drawer content: header ids (record id, session id, copyable), tokens table (5 buckets + total), timing (created, completed, first token, duration, TTFT, output tok/s), cost, model/provider/variant, agent/sessionAgent, finish + error type/status, session title (link button "Open session" → ctx.navigate('sessions', {session})), tools list, links: "Records for this session", "Records for this day".
4. **Pagination** footer: "Showing 1–50 of 2,005" + Prev / page number buttons (window around current: 1, …, p-1, p, p+1, …, last) / Next; disabled states; `aria-current="page"` on active page button.
5. **States**: loading skeleton rows while fetching (keep previous table dimmed `.rc-busy` optional); error state inline with Retry; empty → if any filter active: `UI.emptyState({ icon:'filter', title:'No responses match these filters', message:'…', actionLabel:'Reset filters', onAction })`; if ledger empty: "No responses recorded yet" + Sync now.
- Performance: pageSize ≤ 200 rows, fine.
- Accessibility: table headers `scope="col"`, sortable headers not required; selects labeled via `aria-label` or visible labels (visible small labels above controls if space allows; at minimum aria-label). Offline banner.

### 6.9 `settings` — `settings.js` / `settings.css` (prefix `.st-`)

Uses `ctx.getStatus()` (source, ledger, settings), `ctx.getSettings()`, `PUT /api/settings`, `POST /api/sync`.

Layout: `.page-stack` with 4 cards + a sticky save bar (`.st-savebar`) or top actions:
1. **Data source** card: status summary (`source.readable` → good badge "Connected", else danger/warn "Source unavailable"; error text when present), key-value grid: Resolved source path (mono, copyable), Auto-detected path (mono), Ledger file (mono + size formatted via bytes→KB/MB), Counts: source records/sessions/prompts vs ledger records/sessions/prompts; First/last event timestamps; Last sync (`fmtRelative(lastSyncAt)` + duration ms). Editable: `dataSourcePath` input (placeholder = auto-detected path, hint "Leave empty to auto-detect the LarpCode database."). Buttons: "Sync now" (calls `ctx.api('/api/sync', { method:'POST' })`, disables while running, toast "Sync complete · N responses" or error toast; then `ctx.refresh()`), and note that changing path + Save re-syncs.
2. **Local watch limits** card: intro paragraph honestly explaining LarpCode exposes no plan ceiling; bars use these local budgets; 0 = no limit. Three number inputs (min 0, step 1, inputmode numeric): Session limit (5 hours), Weekly limit, Daily limit (optional). Show formatted equivalent under each (update live on input, e.g. `= 250M tokens`). Client-side validation: finite integer ≥ 0; inline `.field__error`.
3. **Weekly reset** card: weekday `<select>` (Sunday..Saturday → 0..6) + hour `<select>` (00:00..23:00 → 0..23), hint text: "Weeks start on {Weekday} at {HH}:00 local time." + computed next reset preview ("Next reset: Mon, Dec 28, 12:00 AM") from current form values (client-side compute, DST-safe local Date). Info line: "Session windows are 5-hour chained windows that start at the first response after the previous window ends; they are not affected by the weekly reset."
4. **Appearance & refresh** card: theme `UI.segmented` (Light / Dark / System) calling `ctx.previewTheme(value)` immediately and keeping the draft value (saved on Save); refresh interval number input 5–3600 seconds with hint "How often the dashboard checks for new responses." Validation inline. Maybe a quiet note "App updates only while this window is open; times when LarpCode Usage is closed are backfilled from LarpCode's local database on next sync." (True: sync scans all messages.)
5. **Save bar**: right-aligned "Reset changes" ghost (restores form to current saved settings and `ctx.previewTheme(saved.theme)`) + "Save changes" primary (disabled while saving; on click validate → build partial payload `{ dataSourcePath, budgets: { sessionTokens, weeklyTokens, dailyTokens }, weeklyResetDay, weeklyResetHour, theme, refreshSeconds }` → `PUT /api/settings` → on success toast "Settings saved", `ctx.refresh()`; on error show inline banner with server message, e.g. "Weekly tokens must be a whole number ≥ 0."). Keyboard: Enter in inputs submits (form `submit` event preventDefault). If user navigates away with a theme preview unsaved, core re-applies saved theme on next render/boot; also on `ctx.onCleanup(() => ctx.previewTheme(savedTheme))`? No — on cleanup re-applying saved theme could fight a successful save refresh; only preview on change and let save/refresh re-apply saved. Acceptable.
6. **About** small card/footer line: "LarpCode Usage 1.0.0 · Local only · reads LarpCode's database read-only and never stores prompts, reasoning or tool output." + timezone display.

- Whole page should stay readable at 1024px (two-column form grids → 1 col under 900px). Inputs labeled with `<label for>`. All states (saving, saved toast, error banner, disabled) explicit.

### 6.10 Smoke-test hooks (core + pages)

- `#view[data-page-state]` transitions `loading` → `ready` | `error`.
- Every page root has `data-page="<route>"` (first child of `#view` should be `.page-stack[data-page="<route>"]`).
- Topbar: `#refresh-btn`, `#page-title`, `#topbar-actions`.
- Nav: `a.rail__link[data-route="<route>"]`.
- `window.__larpcodeUsage.{navigate, refresh, getState}`.
- No `console.error` / uncaught exceptions during normal operation (a failed fetch shows UI, doesn't throw unhandled).


# LarpCode Usage — Art Direction (Redesign v2)

**Status:** authoritative for the v2 redesign. Supersedes the visual language described in the
current `DESIGN.md` (which is regenerated after the build lands).
**Mode:** Operate (a working dashboard: scanability, consistency, real data first).
**World name:** **"The Vermilion Almanac"** — a printerly ledger & night-observatory annual.
**Pin honoured:** warm paper → chalk paper, deep ink type, clay-orange dot matrix, dark indigo
`/usage` slab with periwinkle bars (the Claude Code usage-screen lineage from `PRODUCT.md`),
raised from "tasteful cream dashboard" to an art-directed, editorial apparatus.

> The old UI is the **anti-reference**: uniform rounded pastel cards, timid dot grid, system
> sans everywhere, every block the same weight. Nothing in v2 may look like a generic admin
> template. If a screen could belong to any SaaS dashboard, it is wrong.

---

## 1. The world in one paragraph

LarpCode Usage is a **ledger of machine time** — thousands of agent responses stamped into
days, hours and sessions. We present it the way a great annual almanac or a finely printed
account book would: **chalk-bone paper with real tooth, blue-black ink, one hot vermilion
(clay) ink, and a midnight-indigo instrument slab**. Typography does the heavy lifting:
**Fraunces** (a characterful high-contrast serif) for titles, big figures and italic asides;
**Instrument Sans** for crisp interface and body; **JetBrains Mono** for folios, labels,
timestamps and tabular data. Structure comes from **hairline rules, double rules, generous
margins and asymmetric composition**, not from floating cards. Colour is rationed: ink for
structure, vermilion for the thing that matters on each screen, indigo for the one dark
instrument object (limits / usage slab), periwinkle bars inside it.

**Signature devices (use consistently, never all at once on one block):**

1. **Masthead** — the topbar is a newspaper-style masthead: big Fraunces page title, italic
   Fraunces subtitle, a double hairline under it, metadata/actions aligned right.
2. **The figure** — key numbers are set in Fraunces at display sizes with small mono labels
   (uppercase, 10–11px, tracked). The number is the art; no decorative icon tiles around it.
3. **The ledger strip** — groups of stats separated by vertical hairlines between top and
   bottom rules (not boxes). Label in mono above, value in Fraunces below.
4. **The slab** — the dark indigo instrument panel (limits / usage bars): deep indigo ground,
   faint periwinkle glow and hairline grid, periwinkle bars, paper-white serif figures.
5. **The dot matrix** — activity is stamped in crisp rounded squares (clay heat ramp), larger
   and bolder than v1, on a quiet defined plot; mono month/weekday labels.
6. **Folio meta** — small mono lines like `2026-12-28 · 14:06 IST · 3,312 responses` set in
   `--muted`, separated by middots, used as the quiet voice of every page.

**One authored motion moment:** when a page's data first paints, the activity cells and chart
bars **stamp in** (cells fade/scale in a 12–18 ms diagonal stagger; bars grow from their
baseline, 420 ms with `--ease-out`). Everything else is quiet 120–200 ms state feedback.
`prefers-reduced-motion: reduce` disables all of it.

---

## 2. Art-direction laws

1. **Tokens only.** Raw hex lives only in `public/styles/tokens.css`. No other CSS file may
   contain `#rrggbb` (the static test fails on it). Use `color-mix(in srgb, var(--x) N%, transparent)`
   for tints.
2. **No generic card grids.** Cards are *plates*: `--sheet` ground, 1px `--line`, 12–16px radius,
   hairline header rule, tight internal rhythm. Never nest a plate inside a plate. Never give a
   whole page of equal cards equal weight — compose: one lead object, supporting figures.
3. **No kickers above headings.** Do not render `<p class="eyebrow">…</p>` directly above an
   `h2`/`h3` heading. `.eyebrow`/`.kicker` are *data labels* (above a figure, inside a stat or
   table), never a decorative eyebrow above a title. Existing drawer kickers move visually
   *below* the title (see base.css rule) — or become quiet meta.
4. **No side-tab stripes.** No bar/pseudo-element/inset shadow down the left edge of a row,
   cell, callout or box. Error/selected/subagent rows use tint + badge + icon or a full border.
   (The v1 `records.css` error rows and `sessions.css` subagent rows are being removed.)
5. **No hard offset shadows, no glassmorphism, no gradient text, no emoji.** Icons come from
   `icons.js` only. Soft, low elevation shadows only (`--shadow-sm/md/pop`).
6. **Rounded restraint.** Radii: 4/8/12/16/22/pill. Plates 14–16px; controls 8px; chips/badges
   5–6px or pill; the slab 18px. Nothing bubbly.
7. **Colour rationing.** Ink and paper carry the page. Vermilion (`--clay-*`) marks what is live,
   selected, rising, or primary — at most ~10% of pixels. Indigo appears only on the slab
   (plus tiny indigo bar segments in charts). Semantic colours only for state.
8. **Type hierarchy is unmistakable.** Display = Fraunces 600, tracking ≥ -0.02em, never
   > 6rem. Body = Instrument Sans 14px / 1.55. Labels = JetBrains Mono 10–11px uppercase,
   tracking .08–.1em. Numbers in tables/lists = JetBrains Mono with `tabular-nums`.
   Prose blocks cap at 68ch.
9. **Every state is designed:** hover, focus-visible, active, disabled, loading (skeleton),
   empty, error, stale/offline. Focus ring: `var(--focus-ring)`. Never remove outlines.
10. **Real data only.** No invented numbers, no decorative fake charts, no placeholder copy
    that implies capabilities the app doesn't have. Copy stays short, factual, lowercase-quiet.

---

## 3. Token contract (tokens.css — exact values)

Keep **every existing token name** (pages and tests use them) and add the new ones marked ★.
Fonts are already downloaded in `public/assets/fonts/` (8 woff2 files, variable weight files).

### 3.1 Light theme (`:root, [data-theme="light"]`)

```css
color-scheme: light;

/* Chalk paper & ink */
--paper: #EDEEE9;        --paper-2: #E4E6DF;      /* rail / recessed spine — cooled chalk, never cream */
--sheet: #F7F8F4;        --sheet-2: #F1F2ED;
--tile: #E0E2DB;         --tile-2: #D5D8D0;
--ink: #14161B;          --ink-2: #3A3E48;
--muted: #5A606B;        --faint: #8A909B;        /* faint: decorative/large only */
--line: #D7D9D1;         --line-strong: #BBC0B5;

/* Vermilion (clay) ink ramp */
--clay-50: #FDEDE6;  --clay-100: #FAD8CA; --clay-200: #F5B9A3; --clay-300: #EE9579;
--clay-400: #E87554; --clay-500: #DF5736; --clay-600: #BC3E23; --clay-700: #9A2F18;
--clay-ink: #190C07;   /* text on clay-500/400/300 fills — 5.06:1 on clay-500 */

/* Heat matrix (dot grid) */
--heat-0: #DEE1D8; --heat-1: #F6C6B2; --heat-2: #EF9A7C; --heat-3: #E0653F; --heat-4: #8C2A15;

/* Indigo instrument slab */
--indigo-950: #0E1120; --indigo-900: #151A2E; --indigo-800: #242B4A;
--indigo-300: #B9C0FF; --indigo-200: #DEE2FF; --indigo-400: #8792F0; --indigo-muted: #8F96BE;

/* Semantic state */
--good: #1E6B4E;   --good-bg: #DCEFE5;
--warn: #875708;   --warn-bg: #F7E9CC;
--danger: #AE2A1B; --danger-bg: #F9DED7;
--info: #2F48A6;   --info-bg: #E1E6FA;
--gold: #D9A441;   /* ★ chart series / decorative mark only, not text */
```

### 3.2 Dark theme (`[data-theme="dark"]`) — "Midnight Instrument"

```css
color-scheme: dark;
--paper: #0E1017;      --paper-2: #0A0C12;
--sheet: #151924;      --sheet-2: #1A1F2C;
--tile: #1C2131;       --tile-2: #252B3D;
--ink: #F2EFE6;        --ink-2: #C7C5BE;
--muted: #8F95A3;      --faint: #5C6373;
--line: #232939;       --line-strong: #343C54;

--clay-50: #2B1711; --clay-100: #3C1E15; --clay-200: #5A2A1B; --clay-300: #8A3D25;
--clay-400: #C25532; --clay-500: #FF7A52; --clay-600: #FF9272; --clay-700: #FFB199;
--clay-ink: #1B0D08;   /* 7.36:1 on clay-500 */

--heat-0: #1A1F2E; --heat-1: #4B2A20; --heat-2: #7E3B25; --heat-3: #C6542F; --heat-4: #FF8F68;

--indigo-950: #080A10; --indigo-900: #0F1320; --indigo-800: #1E2438;
--indigo-300: #BFC5FF; --indigo-200: #E0E3FF; --indigo-400: #8C96F5; --indigo-muted: #8F96BE;

--good: #6FD3A3;   --good-bg: #12291F;
--warn: #F0BE63;   --warn-bg: #30250F;
--danger: #FF9384; --danger-bg: #341814;
--info: #A5B2FF;   --info-bg: #1A2142;
--gold: #E8B454;
```

### 3.3 Non-colour tokens (both themes; values in `:root` unless noted)

```css
/* Typography ★ */
--font-display: "Fraunces", "Iowan Old Style", "Palatino Linotype", Georgia, serif;
--font-sans: "Instrument Sans", "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif;
--font-mono: "JetBrains Mono", "Cascadia Mono", Consolas, ui-monospace, monospace;
--text-2xs: 10px; --text-xs: 11px; --text-sm: 12.5px; --text-base: 14px; --text-md: 15px;
--text-lg: 17px; --text-xl: 20px; --text-2xl: 26px; --text-3xl: 34px; --text-4xl: 44px; --text-5xl: 58px;
--tracking-label: .09em; --tracking-tight: -.02em;

/* Radii (tighter, printerly) */
--r-xs: 4px; --r-sm: 8px; --r-md: 12px; --r-lg: 16px; --r-xl: 22px; --r-pill: 999px;

/* Spacing (unchanged names) */
--sp-1: 4px; --sp-2: 8px; --sp-3: 12px; --sp-4: 16px; --sp-5: 20px; --sp-6: 24px; --sp-7: 32px; --sp-8: 40px; --sp-9: 56px;

/* Elevation: quiet, print-like */
--shadow-sm: 0 1px 0 rgba(20,22,27,.04);
--shadow-md: 0 1px 2px rgba(20,22,27,.05), 0 10px 28px -16px rgba(20,22,27,.22);
--shadow-pop: 0 24px 64px -20px rgba(10,12,18,.50), 0 2px 6px rgba(10,12,18,.08);
/* dark: --shadow-sm: 0 1px 0 rgba(0,0,0,.40); --shadow-md: 0 12px 32px -16px rgba(0,0,0,.70); --shadow-pop: 0 24px 64px -16px rgba(0,0,0,.75); */

/* Shell metrics */
--rail-w: 236px; --rail-w-collapsed: 68px; --topbar-h: 104px; --statusbar-h: 32px;

/* Motion */
--ease-out: cubic-bezier(.22, 1, .36, 1);
--ease-spring: cubic-bezier(.34, 1.56, .64, 1);   /* ★ stamp-in */
--dur-fast: 120ms; --dur: 200ms; --dur-slow: 420ms; /* ★ */

/* Focus + texture ★ */
--focus-ring: 0 0 0 2px var(--paper), 0 0 0 4px var(--clay-500);
--grain: url("data:image/svg+xml,...");  /* noise SVG, URL-encoded (# → %23), no raw hex outside url() */
```

Contrast is already verified for the core pairs (ink/paper 15.7, muted/paper 5.5, clay-700 on
clay-50 6.6, clay-ink on clay-500 5.06, clay-600/paper 4.74, all semantic pairs ≥ 5.1,
periwinkle on indigo-950 ≥ 6.5). Re-check any new pair you introduce; body text ≥ 4.5:1,
large ≥ 3:1, controls/icons ≥ 3:1.

---

## 4. Typography

- **@font-face lives at the top of `base.css`** (only 12 stylesheets allowed, no `@import`).
  Paths are relative to `public/styles/`: `url("../assets/fonts/fraunces-latin.woff2")`.
  Declare variable weight ranges (`font-weight: 400 700`) per family/style/subset, using the
  standard latin + latin-ext `unicode-range` pairs. Families: Fraunces (normal + italic),
  Instrument Sans (normal), JetBrains Mono (normal). `font-display: swap`.
- **Roles**
  - Page title `#page-title`: Fraunces 600, 34px (2.125rem), line-height 1.06, tracking -0.02em,
    `text-wrap: balance`, color `--ink`.
  - Page subtitle `#page-subtitle`: Fraunces italic 400, 16.5px, `--muted`, line-height 1.35.
  - Plate titles (`.card__title`, drawer titles, current `h2`/`h3` in pages): Fraunces 600,
    1.15–1.35rem, tracking -0.01em.
  - Big figures (KPI values, calendar total, slab %): Fraunces 600, 1.75–2.75rem
    (`font-variant-numeric: lining-nums tabular-nums`), tracking -0.02em.
  - Section labels / `.eyebrow`: JetBrains Mono 500, 10.5px, uppercase, tracking .09em, `--muted`.
  - Body / UI: Instrument Sans 400–600, 14px, line-height 1.5; small 12.5–13px.
  - Data numerals, timestamps, ids, table cells: JetBrains Mono 400–500, 12–12.5px,
    `font-variant-numeric: tabular-nums`; IDs may be 11.5px `--muted`.
  - Italic Fraunces asides: one per screen at most (subtitle, slab label, empty-state line).
- **Never** set UI labels, buttons, table headers or form inputs in Fraunces. Never set a
  display heading in Instrument Sans. No uppercase for long text.

---

## 5. Shell (shell.css + core.js structure)

Keep the DOM structure core.js renders (brand anchor with `.rail__mark`, `.rail__wordmark`,
`.rail__wordmark-sub`; nav with `.rail__link[data-route]` + `.rail__link-label`; `.rail__sync`;
topbar with `.topbar__titles`, `h1#page-title`, `#page-subtitle`, `.topbar__actions`,
`#topbar-slot`, `#pending-update`, `#refresh-btn`; statusbar groups; drawer; toasts).
CSS-only styling is preferred; core.js edits are allowed only if essential (exports/hooks/ids
must not change, `tests/frontend.test.js` must pass).

- **App grid:** `grid-template-columns: var(--rail-w) minmax(0, 1fr)`; rail sticky, 100vh,
  `overflow-y: auto`, background `--paper-2`, right border 1px `--line`, padding 22px 14px 16px.
- **Rail brand:** mark 30px (existing inline SVG uses clay tokens), wordmark Fraunces 600
  1.32rem `--ink`; `-sub` ("Usage") Fraunces italic 400, `--clay-600`, same size, inline with
  a 6px gap; a hairline under the brand block before the nav.
- **Nav links:** 36px tall, radius 8px, padding 0 10px, gap 10px, Instrument Sans 600 13.5px,
  color `--ink-2`, icon 18px `currentColor` at 75% opacity. Hover: `color-mix(in srgb, var(--ink) 5%, transparent)`
  bg + ink text. **Active / aria-current:** background `--clay-500`, color `--clay-ink`, icon
  full opacity — a vermilion stamp, in both themes. No left border bars.
- **Rail foot:** hairline top; `.rail__sync` as a small colophon block (7px dot + mono 11px
  `--muted` text); Settings link styled like other links below it.
- **Masthead topbar:** background `--paper` (same as content, no card), padding 26px 40px 18px,
  flex space-between, align-items end, gap 24px; **double rule** below:
  `border-bottom: 1px solid var(--line-strong)` + an `::after` 3px lower second hairline (or
  `box-shadow: 0 4px 0 -3px var(--line)`) aligned to the content padding. Titles left, actions
  right (`.topbar__slot`, `#pending-update` as clay pill, `#refresh-btn` as outlined button
  with icon). Non-sticky.
- **View:** padding 30px 40px 56px; inner content max-width 1240px, centered-left (no huge
  empty right gutter at 1440). `.page-stack` gap 28px.
- **Statusbar:** 32px, mono 10.5px uppercase tracking .08em `--muted`, border-top 1px `--line`,
  padding 0 40px, dots + items in a row, gap 10px; right group timezone + "Local only".
- **Collapsed rail ≤ 1100px:** 68px wide, labels hidden (`.rail__link-label` visually hidden /
  display none), links centered 40px squares, brand wordmark hidden, sync text hidden. At
  ≤ 900px keep the collapsed rail (do not break pages relying on content width); at ≤ 640px
  rail becomes a slim top strip or collapsed 56px (keep it usable, no horizontal overflow).
  Test 1440×900, 1024×768, 820×1180 and 390×844.
- **Paper tooth:** a fixed `body::before` noise overlay from `--grain` at ≤ 0.05 opacity
  (pointer-events none; below drawer/toasts). Keep subtle; must not muddy text.
- **Selection / scrollbars:** `::selection { background: var(--clay-200); color: var(--ink); }`;
  `scrollbar-color: var(--line-strong) transparent; scrollbar-width: thin;` + webkit rules.
- **Theme:** `html[data-theme]` switches tokens; `[data-theme="dark"]` is a composed midnight
  theme, not a filter. Update `<meta name="theme-color">` if added.

---

## 6. Base component contract (base.css)

Keep every existing class name working (pages rely on them) and restyle to the new world:

- **Layout utils:** `.page-stack` (column, gap 28px), `.grid-2/3/4` (gap 20–24px; responsive
  collapse), `.row`, `.u-row`, `.u-between`, `.u-gap-*`, `.u-muted`, `.u-small`, `.u-strong`,
  `.u-nowrap`, `.u-right`, `.truncate`, `.scroll-x`, `.sr-only`, `.u-hidden`, `.mono`, `.num`
  (`font-variant-numeric: tabular-nums`, mono family).
- **`.card`** — plate: `background: var(--sheet); border: 1px solid var(--line); border-radius: var(--r-lg); box-shadow: var(--shadow-sm)`; padding 22–24px (`--card-pad` local var ok).
  `.card--flush` padding 0 (inner blocks handle padding). `.card__head` flex baseline
  space-between gap 16px, padding-bottom 14px, `border-bottom: 1px solid var(--line)`, margin-bottom 18px.
  `.card__title` Fraunces 600 1.2rem. No nested cards.
- **`.section-head`** — editorial section rule: flex baseline, gap 12px, title Fraunces 1.15rem;
  optional hairline fill (`::after` flex:1 1px `--line`) for print-like section breaks.
- **`.stat` / `.stat-row` / stat grids** — `.stat`: no box; label (`.stat__label`) mono label
  style; `.stat__value` Fraunces 600 1.9rem tracking -0.02em tabular; `.stat__meta` 12px
  `--muted`; `.stat__meta` supports inline chips. `.stat-row`: ledger strip — horizontal
  cells separated by 1px `--line` vertical rules, top+bottom 1px `--line-strong` (no outer
  box sides), padding 14px 0; wraps at narrow widths.
- **`.eyebrow`, `.kicker`** — mono label style only (no pill, no rule, no dot).
- **`.btn`** — inline-flex center gap 7px, height 34px, padding 0 14px, radius 8px, Instrument
  Sans 600 13px, border 1px `--line-strong`, bg `--sheet`, color `--ink`, transition 120ms.
  Hover: `color-mix(in srgb, var(--ink) 6%, var(--sheet))` + border `--ink-2`. Active: translateY(0.5px).
  Disabled: opacity .5, not-allowed. `:focus-visible` ring. Variants:
  `--primary` = bg `--clay-500`, text `--clay-ink`, border transparent; hover bg `--clay-400`
  (light) / `--clay-600`? use `color-mix(in srgb, var(--clay-500) 86%, var(--ink))` for hover —
  keep contrast ≥ 4.5. `--ghost` = transparent, no border, hover tint. `--danger` = danger text
  on `--danger-bg`, border `color-mix(in srgb, var(--danger) 35%, transparent)`. `--icon` =
  34px square padding 0. `--sm` = 28px height, 12px font, padding 0 10px.
- **`.input`, `.select`, `.textarea`** — height 36px, radius 8px, bg `--sheet`, 1px `--line-strong`,
  padding 0 11px, 13.5px Instrument Sans; hover border `--ink-2`; focus ring + border clay-500;
  `::placeholder` `--faint`; disabled tinted. `--sm` = 28px / 12.5px. Select gets a custom
  chevron (background data-URI or wrapper) with padding-right 30px.
- **`.seg` / `.seg__btn`** — segmented control: inline-flex, padding 3px, gap 2px, bg `--tile`,
  border 1px `--line`, radius `--r-pill`; buttons pill radius, height 26px, padding 0 12px,
  mono 11px uppercase tracking .06em `--muted`; hover ink; `aria-pressed="true"` / `.is-active`
  = bg `--ink`, color `--paper` (inverts in both themes). Focus ring.
- **`.badge`** — inline-flex, mono 10px 600 uppercase tracking .07em, padding 3px 7px, radius
  5px, border 1px solid `color-mix(in srgb, currentColor 28%, transparent)`, bg
  `color-mix(in srgb, currentColor 10%, transparent)`; tones: neutral (muted), clay (clay-700
  text), indigo (indigo-400 text on indigo tint — for slab/charts, light: use `--info`), good,
  warn (warn), danger (danger). On plate surfaces ensure text contrast ≥ 4.5.
- **`.chip`** — pill, mono 11px, padding 4px 10px, border 1px `--line-strong`, bg `--sheet`;
  `--active` = ink fill/paper text; `--button` cursor pointer with hover.
- **`.banner`** — flex gap 10px, padding 12px 14px, radius 10px, **full border** 1px
  `color-mix(in srgb, currentColor 30%, transparent)`, bg tint (`--warn-bg`/`--danger-bg`/`--info-bg`),
  text colour the semantic ink; no side stripes. `.banner--warn`, `--danger`, `--info`.
- **`.dark-panel` (the slab)** — bg `--indigo-950`; color `--indigo-200`; radius 18px; border
  1px `--indigo-800`; padding 22px 24px; background-image: radial periwinkle glow
  (`radial-gradient(120% 90% at 100% 0%, color-mix(in srgb, var(--indigo-400) 22%, transparent), transparent 60%)`)
  plus a faint 24px hairline grid via repeating-linear-gradient in `color-mix(... 7%)`; links
  inside `--indigo-300`; muted text `--indigo-muted`; `.mono` labels inherit indigo-muted;
  buttons inside slab use indigo tokens (page CSS handles specifics).
- **`.table-wrap`** — overflow-x auto, radius 12px, border 1px `--line`, bg `--sheet`; `.table`
  100% width, border-collapse collapse; `th` mono 10px uppercase tracking .08em `--muted`,
  text-align left, padding 10px 12px, border-bottom 1px `--line-strong`, white-space nowrap;
  `td` padding 10px 12px, border-bottom 1px `--line`, vertical-align middle; tbody tr:last-child
  td no border; tbody tr:hover bg `color-mix(in srgb, var(--ink) 3.5%, transparent)`;
  `.table--compact td/th` padding 7px 10px; right-aligned numeric cells via `.num`/page CSS.
  `.table` inside a `.card--flush` loses its outer border (`.card .table-wrap { border:0; border-radius: 0 }`).
- **`.meter`** — height 6px, radius pill, bg `--tile`; `.meter__fill` radius pill, bg `--clay-500`,
  width via inline style; transition width 420ms `--ease-out`.
- **`.field`, `.field__label`, `.field__hint`, `.field__error`** — label 12.5px 600 `--ink-2`
  (not uppercase); hint 12px `--muted`; error 12px `--danger`. `.legend`/`legend__item` swatch 10px.
- **`.skeleton`** — `.skeleton-text/title/block` shimmer using `--tile`/`--tile-2` gradient,
  1.4s linear infinite; disabled under reduced motion. `.skeleton-wrap` stack gap 10px.
- **`.empty`, `.error-state`** — centered column, padding 40px 24px, `.empty__icon` 36px in a
  48px `--tile` circle (subtle, not a hero), `.empty__title`/`.error-state__title` Fraunces 600
  1.3rem, `.empty__msg`/`.error-state__msg` 13.5px `--muted` max 46ch; `.empty__actions` row gap 8px.
- **`.rows` / `.row`** — hairline-separated list rows (row padding 12px 0, border-bottom 1px
  `--line`; last no border); `.row--button` hover tint + pointer; `.is-clickable` cursor pointer.
- **`.link`** — color `--clay-600`, underline on hover with `text-underline-offset: 3px`.
- **`.divider`** — 1px `--line`; `.dot` 7px circle tone colours (`--good`, `--warn`, `--danger`, `--clay`).
- **`.update-pulse`** — pill clay-500/clay-ink, mono 11px uppercase; gentle pulse ring (reduced-motion off).
- **Drawer (in shell.css):** `.drawer-root` fixed inset 0 z-index 60; `.drawer-overlay` bg
  `color-mix(in srgb, var(--ink) 45%, transparent)`; `.drawer` width `min(var(--drawer-w, 460px), 94vw)`,
  bg `--sheet`, border-left 1px `--line`, `--shadow-pop`, slide-in 240ms `--ease-out`;
  `.drawer__head` padding 22px 24px 16px, border-bottom 1px `--line`, flex space-between start;
  its inner title block uses `display:flex; flex-direction:column` with **title first** (Fraunces
  1.5rem, order 1), kicker below as mono meta (order 2, `--clay-600`), subtitle (order 3,
  13px `--muted`); `.drawer__body` overflow-y auto, padding 20px 24px 32px. Reduced motion: no slide.
- **Toasts (in shell.css):** `.toasts` fixed bottom right (above statusbar), stack gap 8px,
  z-index 80; `.toast` bg `--ink`, color `--paper`, radius 10px, padding 10px 14px, 13px,
  `--shadow-pop`, icon coloured by tone (`--good` etc. via color-mix with paper for dark toast
  legibility: use `--clay-300` for danger on dark? simpler: toast in light = ink bg; in dark =
  `--sheet-2` bg with border; keep tone icon visible ≥ 3:1).
- **`.skip-link`** — visually hidden until focus, then top-left clay-500/clay-ink pill.

---

## 7. Charts (charts.css — owned by the charts worker)

Do not change the 8 exports, the DOM classes listed below (tests + integrator suites rely on
them), zero imports, no `innerHTML` in charts.js (DOM builder only). Restyle visuals only;
minor markup additions (e.g. a wrapper or label element) are allowed if class names survive.

- **`.dot-cal`** — the star. Cells **15px** (`.dot-cal__cell`), radius 4px, gap 4px, bg `--heat-0`
  via `data-level` 0–4 → `--heat-0..4`; border none. Hover: transform scale(1.18) + outline 1.5px
  `--ink-2`; `.is-selected`: box-shadow `0 0 0 2px var(--paper), 0 0 0 4px var(--ink)`; focus-visible
  ring. Month row + weekday row: JetBrains Mono 10px `--muted`; only show month label when that
  week starts a month (whatever charts.js already does — keep logic). Plot sits on a
  `color-mix(in srgb, var(--tile) 45%, transparent)` pad with radius 10px? Optional — prefer clean
  paper, no box. One authored moment: cells `animation: cell-in 420ms var(--ease-spring) both`
  with `animation-delay: calc(var(--i, 0) * 8ms)` — charts.js sets `--i` per cell (index within
  the grid, capped ~60) if not already; disabled under reduced motion.
- **`.hour-dots`** — 24 cells, crisp 12–14px rounded squares, same heat ramp + selected ring.
- **`.heat-grid`** — cells radius 3px, heat ramp, 2px gap; row/col heads mono 10px `--muted`;
  hover outline; selected ring; cells button accessible (title/aria-label from JS).
- **`.col-chart`** — `--col-n` columns; plot with faint horizontal gridlines (repeating
  linear-gradient using `--line` at 60%); bars: `.col-chart__bar` width, flex column-reverse,
  radius 3px 3px 0 0, bg `--clay-400` (hover `--clay-500`), selected/active bar = `--clay-600`?
  In dark, `--clay-500` main; segments use tone classes if present (`col-chart__seg` backgrounds
  via tone map); zero bars (`--zero`) hairline `--line`; labels mono 10px `--muted`; scroll
  shadows only if needed. Bars grow: `transform-origin: bottom; animation: bar-grow 420ms var(--ease-out) both;`
  with small per-column delay via `--i` if charts.js can set it.
- **`.bar-rows` / `.bar-row`** — label 13px Instrument Sans 500 `--ink`; track height 8px radius
  pill bg `--tile`; fill `--clay-500` (tone variants via `.is-*`/inline `--tone` if JS sets it;
  keep existing markup); value `.bar-row__num` mono 12px tabular right; meta 11.5px `--muted`;
  hover row tint when `.bar-row--button`.
- **`.stacked` / `.stacked__seg`** — height 10–12px, radius pill, gap 2px between segments
  (use border-radius on ends), tones: clay (`--clay-500`), clay-deep (`--clay-700`), indigo
  (`--indigo-400`), gold (`--gold`), neutral (`--faint`), good/warn/danger semantic; legend
  `.legend__swatch` 10px rounded 3px; labels 12px; values mono tabular.
- **`.line-chart`** — SVG strokes 2px (vector-effect non-scaling-stroke); grid lines `--line`
  1px dashed optional; dots r=3 fill `--sheet` stroke tone 2px; x/y labels JetBrains Mono 10px
  `--muted`; area fills at 10–14% opacity; legend chips.
- **`.sparkline`** — 1.5–2px stroke, no dots, optional area 10%.
- Tone mapping helper expectation: existing tone class names in charts.js stay; map them to
  tokens: clay → `--clay-500`, clay-deep → `--clay-700`, indigo → `--indigo-400`,
  good → `--good`, warn → `--warn`, danger → `--danger`, neutral → `--faint`, gold → `--gold`.
- `prefers-reduced-motion: reduce` — no animation/transition on chart elements.

---

## 8. Page compositions (owned by page workers)

General: each page worker owns its `public/js/pages/<name>.js` + `public/styles/pages/<name>.css`
only. You may adjust markup inside your page, but **keep every existing class name and DOM hook
in use** (integrator suites + static tests rely on them: `.ov-calendar`, `.ov-hero`, `.ov-usage`,
`.ov-mini`, `.ov-stats`, `.ov-kpis`, `.ov-cal__range`, `.ov-cal__open`, `.ov-cal__figure`,
`.ov-cal__total-label`, `.ov-day`, `.ov-day__tiles`, `.ov-day-tile`, `.ov-day-session`,
`.ov-day__foot`, `.ov-usage__settings`, `.rc-row[data-record-id]`, `.rc-pagenum[data-page-target]`,
`.rc-pager`, `.rc-pager__info`, `.rc-summary__count`, `.rc-summary__actions`, `.rc-sessionlink`,
`.rc-drawer__open[data-rc-action="open-session"]`, `.se-row[data-session-id]`, `.se-row--sub`,
`.se-child`, `.se-turn[data-record-id]`, `.se-drawer__open`, `.se-parentlink`, `.se-search__input`,
`.se-title`, `.se-timeline-*`, `.ac-cal`, `.ac-detail`, `.ac-detail__records`, `.ac-detail-host`,
`.ac-export-day`, `.ac-hours__meta`, `.ac-sessions`, `.dot-cal__cell[data-date]`,
`.hour-dots__cell[data-hour]`, `.seg__btn[aria-pressed]`, `.tl-sort`, `#tl-tools-body`, `.tl-sort`,
`.tl-*`, `.mo-model[data-...]`, `#mo-sort`, `#mo-model-grid`, `.mo-model__id`, `.us-limits`,
`.us-limits__adjust`, `.us-period`, `.us-toggle`, `.us-window-row`, `.st-card`, `.st-theme-seg`,
`#st-save`, `#st-save-state`, `#st-sync`, `#st-sync-label`, `#st-banner`, `#st-reset`,
`#st-daily-limit`, `#st-daily-limit-error`, `.st-kv__value`, plus every `id` already in the page).
Add new prefixed classes freely — every `prefix-*` token in JS must exist in your CSS or shared CSS.
No raw hex in page CSS. Top-level selectors must include your prefix or `[data-page="<name>"]`.
Remove left side-stripe patterns (no `border-left` accent bars / inset stripe shadows on rows).
Avoid `.eyebrow`/`kicker` directly above headings. Respect `ctx.isCurrent()` and offline banner
guards (`readable === false`), escaping, real data only. Use `prefers-reduced-motion` to disable
any new motion.

### Overview (`overview.*`) — the frontispiece
- First viewport at 1440×900: masthead + hero + ledger strip all visible; hero bottom ≤ ~500px.
- **Hero grid:** `grid-template-columns: minmax(0, 1.58fr) minmax(0, 1fr)`, gap 22px.
  - Left `.ov-hero`/`.ov-calendar` plate: header row = "Activity" plate title (Fraunces) + range
    segmented control (`.ov-cal__range .seg`), then the **figure**: `.ov-cal__total-label` small
    mono label and `.ov-cal__total` / `.ov-cal__figure` headline in Fraunces 2.6rem (the big
    number is the hero of this plate), plus a one-line italic Fraunces aside if the markup has
    one. Then the dot calendar (larger cells per charts.css) and a foot row with streak/legend
    in mono/12px. Give the plate a little more padding (26px) and let the calendar breathe.
  - Right column: `.ov-usage` = `.dark-panel` **slab** (showpiece): top meta line "Local budgets"
    mono indigo-muted + settings link `.ov-usage__settings` (periwinkle text link, not a gray
    button); the % `.ov-usage__pct` in Fraunces 2.6rem paper-white; label in italic Fraunces
    indigo-300; periwinkle bar `.ov-usage__bar` 10px tall with round caps on indigo-800 track
    and a pace tick; rows with mono numbers; footer reset countdown + pace chip. Ensure bar fill
    uses `--indigo-300`/`--indigo-400`. `.ov-mini` below slab: two cells separated by hairline,
    values Fraunces 1.5rem, labels mono.
  - `.ov-kpis` / `.ov-stats`: ledger strip (rules top/bottom, vertical hairlines between cells),
    value Fraunces 2rem, label mono; warning variant uses `--warn`/`--clay-700`.
  - `.ov-lower`: 2 plates: attribution (`.ov-attr__card` — `.ov-attr__rows` rows with thin clay
    bars and mono values; no card-in-card look) and insights (`.ov-insights` — `.ov-insight`
    items as margin notes: hairline separators, vermilion dot, title 600 13.5px, body 13px
    `--ink-2`, detail mono 11px `--muted`). Single-column modifier `.ov-lower--single` kept.
  - `.ov-heat` (if present) plate for hourly/weekday heat: tidy.
  - Empty/error/loading states keep class names (`.ov-empty-card`, `.ov-empty-grid`), styled
    as editorial empty plate with Fraunces title.

### Usage (`usage.*`) — the instrument room
- `.us-period` segmented range; `.us-stats` ledger strip of 4 figures (first value may be text —
  `.us-stat__value--text` Fraunces 1.6rem).
- `.us-limits` = a wide `.dark-panel` slab (or page-styled dark): title Fraunces italic 1.4rem
  paper-white, intro indigo-muted 13px; three limit rows (`.us-limit`) each: label mono
  indigo-muted + status chip; big % Fraunces 2rem; `.us-bar` (10px, periwinkle fill on
  indigo-800 track with pace tick `.us-bar__tick`); meta rows (`__tokens`, `__reset`, `__pace`)
  in mono 11.5px indigo-muted/indigo-300; burn/status colors mapped to indigo/gold/danger-on-dark
  readable tokens (e.g. warn in slab = `--gold` / `--indigo-300`). `.us-limits__foot` holds
  "Adjust limits" (`.us-limits__adjust`) as periwinkle link + updated mono text.
- `.us-windows` / `.us-weeks`: printed account tables — sticky first column not required; mono
  numerics right aligned, hairline row rules, subtle clay bar in token cells (`.us-cell-stack`,
  `.us-bar__fill`), `.us-week-row--extra`/`.us-window-row--extra` hidden unless expanded (keep
  JS behavior); `.us-toggle` as small outlined button.
- `.us-insights-card`/`.us-insights`: margin-note list like overview. `.us-card` plates for
  agents/projects/models/tools breakdowns using `.bar-rows`/minibars and mono values. `.us-attr`
  tints minimal. Drawer content `.us-drawer*`: tiles as mini ledger strip, mono rows.

### Activity (`activity.*`)
- `.ac-cal` plate + `.ac-detail` plate side-by-side (approx 1.45fr / 1fr); calendar larger
  cells; export buttons (`.ac-export-day`) as small outlined buttons in detail foot.
- `.ac-detail`: selected day as a folio: date in Fraunces 1.6rem, a ledger strip of tiles
  (tokens, responses, sessions, prompts, tool calls, errors) — tiles are rule-separated cells,
  not boxes; mix rows with thin bars; session list rows hairline.
- `.ac-hours`: hour-dots presented under a plate header with meta; `.ac-hours__meta` mono.
- `.ac-sessions`: table/list of that day's sessions as editorial index rows.

### Sessions (`sessions.*`)
- List view: toolbar (`.se-toolbar`: search input with icon, sort select, filter select, result
  count mono) on paper without heavy card; `.se-table` rows as index entries: title Fraunces
  600 1.1rem (`.se-title`), project/id meta mono 11.5px muted, model/agent chips subtle,
  tokens right in mono with `.se-tokens__meter` thin clay bar; row hover tint; **subagent rows**
  `.se-row--sub`: no left stripe → inset indent, branch glyph/connector, bg
  `color-mix(in srgb, var(--tile) 55%, transparent)`, child rows `.se-child` as indented
  hairline cards or flat rows with title 13.5px Instrument 600.
- Detail view: breadcrumb `.se-crumb` (mono small), header: title Fraunces 1.9rem, stat strip
  `.se-stats` (ledger strip), badges, project meta, parent link `.se-parentlink` as a plate-less
  callout with hairline border. `.se-children` grid of child session cards (flat, hairline,
  hover clay border). **Timeline** `.se-turns`: vertical hairline rail with turn items; each
  `.se-turn` is a flat row/plate (no nested cards): turn index in Fraunces italic (real
  sequence), model + variant + time mono, token numbers mono tabular right, tool chips
  `.se-toolchip` as mono pills, expand affordance `.se-drawer__open`. Break cards
  `.se-break-card` subtle dashed hairline (context gaps). Drawer content tidy.
- Empty/loading/error states keep hooks (`.se-busy`, `.se-empty`, `.se-zero`).

### Models (`models.*`)
- Model register: `.mo-model` plates with model name in Fraunces 1.35rem (id `.mo-model__id`
  mono muted), big share %, stacked token-mix bar, mini stats as ledger rows, top projects/agents
  bars. `.mo-grid` (#mo-model-grid) 2 columns at wide, 1 below 1000px. `#mo-sort` select in a
  toolbar row. Daily-by-model chart plate and finishes table styled as printed table.

### Agents & Tools (`tools.*`)
- Toolbar: title/section head + `.tl-sort` select; tables in plates; tool rows with mono name,
  category badge, call counts mono right, thin clay bars; categories as compact cards; agent
  cards with mono ids; skills/MCP sections as ledger lists. Keep `#tl-tools-body` tbody and
  sort behavior. Bars via `.meter`/`.bar-rows` with `--clay-500`; no rainbow colours.

### Records (`records.*`) — the ledger
- Filter bar `.rc-filters` as a query strip: search input, selects, errors-only toggle (chip
  or small pill button, pressed state ink fill), reset link; active filter chips row.
- `.rc-summary`: mono count line + export buttons (CSV/JSON) as outlined small buttons.
- `.rc-table`: dense printed ledger — sticky header within scroll wrapper, mono timestamps and
  token columns right aligned, session link `.rc-sessionlink` clay, agent/project plain text,
  finish/status badges mono. **Error rows:** remove the left inset stripe — use bg
  `color-mix(in srgb, var(--danger-bg) 70%, transparent)` + danger-tinted dot/badge; hover
  slightly stronger. Rows clickable to open `.rc-drawer` (keep hooks).
- `.rc-pager`: folio pagination — mono "Page 1 of 41 · 3,280 responses" (`.rc-pager__info`),
  prev/next buttons, numbered page buttons pill; `aria-current="page"` = ink fill.
- Drawer `.rc-drawer`: definition sections as ledger k-v rows (label mono muted, value mono/sans
  ink), token buckets ledger strip, tools chips, actions (open session) periwinkle/clay link.

### Settings (`settings.*`) — house rules
- Plates: `.st-card` with clear section titles (Fraunces) — Data source (`.st-kv` rows,
  path input, Sync now button, banner `#st-banner`), Local budgets (3 fields with suffixes and
  validation error text), Schedule (weekly reset day/hour with upcoming preview), Display &
  refresh (theme segmented control `.st-theme-seg` with 3 buttons + save bar `#st-save`,
  `#st-save-state` mono status). Inputs per base spec. No side stripes. Keep all IDs and hooks
  (`#st-daily-limit`, `#st-daily-limit-error`, `#st-reset`, `#st-save`, etc.). Save button
  primary clay. Inline preview swatches for theme buttons are welcome (small circles with
  paper/ink/clay tokens).

---

## 9. Motion & material

- Durations: state feedback 120–200ms; the one authored moment (data stamp-in) 420ms.
- Easing: `--ease-out` for reveals/widths; `--ease-spring` only for the cell stamp.
- Hover states: never jump layout; color/border/tint only (+ tiny translate on buttons).
- All animation/transition must be disabled or reduced under `@media (prefers-reduced-motion: reduce)`.
- Texture: paper grain overlay (≤0.05 opacity) + slab grid/glow. No other textures, no gradients
  on text, no glowing neon.

## 10. Invariants (non-negotiable)

- No runtime external network: fonts/CSS/JS/icons local. CSP unchanged.
- Never print/copy tokens or secrets; never store prompt/reasoning/tool output text.
- Keep `public/index.html` mounts (`#app #skip-link #rail #topbar #view #statusbar #drawer-root #toasts`),
  one module script `js/core.js`, exactly 8 page stylesheets; local refs must resolve.
- `tests/frontend.test.js` static rules (12 CSS files, no raw hex outside tokens.css, brace balance,
  page CSS scoping, prefix-class evidence, icons, charts exports/DOM-stub, core exports/hooks,
  no prompt field references) must stay green. Run `npm test` (105 tests expected).
- Do not edit `tests/**`, `src/server/**`, `package.json`, `scripts/**`, `README.md`, `DESIGN.md`
  unless your lane explicitly owns them.
- Product behaviour (routes, API calls, filters, exports, deep links, theme persistence) unchanged.

## 11. Definition of done for v2

1. Every page looks unmistakably part of *The Vermilion Almanac*: masthead type, chalk paper,
   ink, vermilion, indigo slab, Fraunces/Instrument/JetBrains Mono in their roles.
2. First viewport of each page is composed (clear lead element, no overflow/clipping at
   1440×900, 1024×768, 820×1180). No horizontal page scroll.
3. Light and dark themes both composed; contrast AA verified on text pairs.
4. `impeccable detect --json` on `public/index.html public/js public/styles` reports **0 errors**,
   and no `side-tab`/`cream-palette` warnings (grain/screenshot colours must not read as beige).
5. Screenshots (light + dark) captured for every page; `matrix` + `interact` suites still pass
   (after any driver-hook updates); `npm test` green.
6. `DESIGN.md` regenerated from the final code; `README.md` updated (fonts, installer).

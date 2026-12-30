# Surface brief — LarpCode Usage app (all pages)

Mode: Operate
Primary target: `public/index.html` (shell + Overview first viewport)
Related targets: Usage, Activity, Sessions, Models, Agents & Tools, Records, Settings

## Job

The user opens this from the Desktop to read local LarpCode token usage in seconds: headline usage, Claude Code-style limit windows, the orange activity dot matrix, and the full auditable record of every response.

## Audience

One power user on Windows running parallel coding agents; knows Claude Code's usage/stats screen and wants that reading comfort plus far more depth.

## Success

- First viewport answers: total tokens, responses, sessions, active days, peak hour, favorite model, current Session/Week usage, and the dot-matrix activity calendar.
- Every number can be drilled into: day → hour → session → response → export.
- Works with one day of real data and scales to a year of dots and tens of thousands of records.
- No fake provider limits: budgets are explicitly labeled local watch limits.

## Constraints

- Light warm-paper theme is default; dark theme is a real alternate, not an inversion afterthought.
- Warm cream ground, ink text, clay/orange data accent, plus one blue-violet reserved for the `/usage`-style window panel; state colors only for real meaning.
- No purple gradients, glassmorphism, nested card shells, emoji icons, or exploded hero-metric templates.
- Native controls (buttons, tabs, inputs, selects, tables, drawers) only.

## Direction contract

- **THESIS:** A warm Claude Code usage ledger where the clay-orange dot matrix is the hero and the `/usage` window reads as an instrument panel; it refuses the generic dark SaaS analytics dashboard.
- **OWN-WORLD:** Warm ivory paper (`#F3EFE5` ground, `#FBF9F3` sheet, `#ECE6D9` tiles), ink `#211D18`, clay accent ramp `#F1C3AF → #D97757 → #A6442A`, and a single deep indigo terminal slab (`#14161D` with `#B5B9F2` bars) for usage windows. Rounded 14–20px tiles, hairline sand borders, tabular figures, a compact editorial sans paired with a crisp mono only for data/IDs. Icons are authored 1.6px stroke SVGs.
- **STORY:** The user sees their cumulative LarpCode usage in the same visual rhythm as Claude Code's usage screen, recognizes the orange activity calendar, reads their current session/week pace, then drills into sessions, models, agents, tools, or every individual response.
- **FIRST VIEWPORT:** Left icon-and-label rail (brand mark top, 7 destinations, sync + settings pinned bottom). Main sheet: top row title "LarpCode Usage" with range control and refresh; a two-column hero band where the left ~62% holds the full-width dot-matrix calendar with month/weekday labels and key figures above it, and the right ~38% stacks the dark `/usage` session/week slab above three compact tiles (active days, peak hour, favorite model). Below the fold, a dense attribution strip and insights.
- **FORM:** Operate-mode dashboard, pinned brief reference `seed: none (pinned)` — "the same style [as the] claude code usage screen ... the famous one with dots dots dots ... representing days or hours".
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

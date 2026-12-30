# LarpCode Usage

[![Tests](https://github.com/sanketh-l/larpcode-usage/actions/workflows/test.yml/badge.svg)](https://github.com/sanketh-l/larpcode-usage/actions/workflows/test.yml)

Local-first Windows dashboard and durable ledger for LarpCode token usage.

**Open source under the [MIT License](LICENSE).** Repo: [`sanketh-l/larpcode-usage`](https://github.com/sanketh-l/larpcode-usage) — download the prebuilt Windows installer from [Releases](https://github.com/sanketh-l/larpcode-usage/releases/latest).

It reads LarpCode's local SQLite database strictly read-only, mirrors message-level assistant-response metadata into its own ledger, and **never stores prompts, reasoning, assistant text, tool inputs or tool outputs**. Everything runs on `127.0.0.1` — no accounts, no telemetry, no external network calls at runtime.

The interface is built on **"The Vermilion Almanac"** art direction — cooled chalk paper (`#EDEEE9`), blue-black ink, one vermilion clay accent (`#DF5736`), a single midnight-indigo usage-limits slab with periwinkle bars, and printed plates instead of floating cards. Three variable fonts (**Fraunces**, **Instrument Sans**, **JetBrains Mono**) are bundled locally under `public\assets\fonts\` (no font CDN, no external request at runtime — the CSP stays `self`-only). Both **light** ("Chalk paper & ink") and **dark** ("Midnight Instrument") themes are fully composed. See [`docs\ART-DIRECTION.md`](docs/ART-DIRECTION.md) and [`DESIGN.md`](DESIGN.md).

- [Features](#features)
- [How it works](#how-it-works)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [API reference](#api-reference)
- [Exports](#exports)
- [Privacy and security](#privacy-and-security)
- [Project structure](#project-structure)
- [Testing](#testing)
- [Troubleshooting](#troubleshooting)
- [Uninstall](#uninstall)
- [Contributing](#contributing)
- [License](#license)

---

## Features

- **Overview** — almanac frontispiece: dot-matrix activity calendar (15px heat cells, Fraunces figures on chalk paper), the dark indigo `/usage` limits slab with periwinkle bars, two hairline mini figures (active days, peak hour), a 5-column KPI ledger strip, attribution (models / main vs subagent / agents / projects), daily usage chart, weekday × hour heat grid and data-driven insights.
- **Usage** — current 5-hour session window, weekly and optional daily limits with pace, burn rate, projection and exhaustion warnings; all 5-hour windows, weekly buckets, "where tokens went" attribution and top tools.
- **Activity** — full-history calendar, hour-of-day dots, weekday × hour heat grid, and a selected-day breakdown (models, agents, projects, tools, sessions) with CSV/JSON export of the day.
- **Sessions** — root sessions and subagents in one list with search, filter, sort and project filter; detail view with a turn timeline (prompt markers + responses), subagent tree/parent link, models/agents/tools breakdown and a response drawer.
- **Models** — model cards with share, speed, TTFT, cache-hit rate and recorded cost; token mix, variants, finish reasons, by-agent table and a stacked daily-by-model chart.
- **Agents & Tools** — tool call table, category tiles, daily tool-call chart, per-agent metrics, main vs subagent comparison, skills invoked and MCP tools.
- **Records** — filter bar (search, day, agent, project, model, finish, errors-only, sort, direction, page size), dense paginated table, record drawer, and CSV/JSON exports for records, daily aggregates and sessions.
- **Settings** — data source path + **Sync now**, local watch limits, weekly reset day/hour, theme (light / dark / system) and refresh interval.
- **Desktop shortcut + shell** — a Desktop shortcut (dev) or the Windows installer's Desktop/Start Menu shortcuts launch the Electron desktop shell (own window, private API child process); without Electron installed the dev shortcut falls back to Microsoft Edge `--app` mode with a hidden local server.

## How it works

```
LarpCode opencode.db  (%APPDATA%\ai.larpcode.desktop\xdg\data\opencode\opencode.db)
   │  opened read-only (node:sqlite DatabaseSync, readOnly: true, busy_timeout = 5000)
   │  reads: project, session_v2, session_message
   │  imports: session_message rows of type 'assistant' that carry tokens, finish or error
   ▼
data\ledger.sqlite  (WAL mode)
   tables: sessions · records · prompts (id, session, timestamp only) · meta
   upsert-only: rows are never auto-deleted when LarpCode drops a session
   │
   ▼
analytics (src\server\analytics.js)  →  HTTP API on 127.0.0.1:4319  →  vanilla ES-module SPA (public\, no bundler)
```

- **Source of truth is message-level.** Each qualifying `assistant` message is one *record*. LarpCode's `session_v2` totals are stale/incomplete and are never used for usage math (in the first real snapshot `session_v2` summed to ~39.7M tokens while assistant responses summed to 169,905,025).
- **Token buckets.** `input`, `output`, `reasoning`, `cacheRead` (`tokens.cache.read`), `cacheWrite` (`tokens.cache.write`); `total` is the sum of the five. `cost` is the value LarpCode recorded on the message ($0 for free models).
- **What a record keeps.** IDs, timestamps, model/provider/variant, agent, the five token counts, cost, finish reason, error type/status, timing (`durationMs`, `ttftMs`), and tool-call **names, status and category** (plus the skill name for `skill` calls). Nothing else.
- **Durable history.** Sync scans the source and upserts into the ledger. If LarpCode is closed, its DB is locked or missing, the API keeps serving the last good ledger and `/api/status` reports `source.readable: false`.
- **Local watch limits, honestly labeled.** LarpCode exposes no plan ceiling locally, so the dark `/usage` slab shows **local budgets** you configure — the UI always labels them "Local watch limits". Defaults: session `250,000,000`, weekly `1,000,000,000`, daily `0` (off). `0` means no limit.
- **5-hour session windows** are chained: a window starts at the first response and covers `[start, start + 5h)`; the next response at or after the end starts a new window. Weekly reset does not affect them.
- **Weekly window** starts at the most recent local `weeklyResetDay` at `weeklyResetHour` and resets 7 days later (default Monday 00:00 local; day `0` = Sunday … `6` = Saturday; DST-safe local date math). **Daily** window is local midnight to next local midnight.
- **Time zone.** All day, hour, weekday and limit buckets use the server's local time zone; dates are `YYYY-MM-DD` keys.
- **Sync cadence.** The server syncs once at boot, then every `refreshSeconds` (default 20 s, allowed 5–3600). The browser UI polls `/api/status` at the same interval and re-renders only when the `signature` changes (`records:lastSyncAt:lastEventAt:syncingFlag`). `POST /api/sync` (the **Refresh** button) awaits a fresh sync.
- **Non-blocking startup and worker sync.** The server begins listening before the first sync; initial, periodic, manual and settings-path syncs run in a `node:worker_threads` worker (`src\server\sync-worker.js`), with single-flight coalescing (latest source path wins) and fingerprint skipping for unchanged non-forced periodic syncs. `GET /api/status` exposes `source.syncing` and `source.syncStartedAt`; while `source.syncing === true` the UI shows `Syncing first time…`, `Syncing…` or `Importing LarpCode DB…` and polls every 2 s instead of the normal interval. Changing `dataSourcePath` in settings waits up to 3000 ms for the new sync, then returns while it continues in the background. The desktop shell's server-readiness timeout is 45 s.

## Quick start

**Requirements:** Windows 10/11 and **Node.js ≥ 24** (the server uses the built-in `node:sqlite` module). No build step.

```powershell
git clone https://github.com/sanketh-l/larpcode-usage.git
cd larpcode-usage
npm install        # optional but recommended: installs Electron (devDependency)
npm test           # 116 tests on Node's built-in test runner
```

Without `npm install` the desktop shortcut and `npm start` still work through the Edge `--app` fallback.

### Windows installer (.exe)

A prebuilt NSIS installer is attached to the [latest GitHub Release](https://github.com/sanketh-l/larpcode-usage/releases/latest) (`LarpCode-Usage-Setup-1.0.0.exe`); rebuilding from source writes the same artifact to `dist\LarpCode-Usage-Setup-1.0.0.exe`. Windows 10/11 x64, **per-user** (no administrator rights), with a chosen install folder (default `%LOCALAPPDATA%\Programs\LarpCode Usage`) and **Desktop + Start Menu** shortcuts named **LarpCode Usage**. The build is unsigned, so SmartScreen may show "Windows protected your PC" — click **More info → Run anyway**. Silent install:

```powershell
Start-Process -FilePath .\dist\LarpCode-Usage-Setup-1.0.0.exe -ArgumentList '/S', '/D=C:\Some\Folder\LarpCodeUsage' -Wait
# /D= must be the last argument, unquoted, and the path must not contain spaces.
```

The installed app is self-contained (bundled Electron runtime, no npm install needed) and stores its ledger and settings in `%APPDATA%\LarpCode Usage\data` (`ledger.sqlite`, `settings.json`) — outside the install folder and **kept on uninstall**. Rebuild from source with `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-installer.ps1` (or `npm run build:installer`; needs `npm install` for Electron/electron-builder; the script accepts `-ForceDependencyInstall`). Full details, verification run and known limitations: [`docs\INSTALLER.md`](docs/INSTALLER.md).

### Entry points

| Entry point | What it does |
|---|---|
| **Installed app "LarpCode Usage"** | Installed from `dist\LarpCode-Usage-Setup-1.0.0.exe` (default folder `%LOCALAPPDATA%\Programs\LarpCode Usage`). The Desktop and Start Menu shortcuts run `<install>\LarpCode Usage.exe` — packaged Electron shell with app files under `resources\app\`, its own `ELECTRON_RUN_AS_NODE` API server child on a loopback port, and data in `%APPDATA%\LarpCode Usage\data`. |
| **Desktop shortcut "LarpCode Usage" (dev)** | Created by `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install.ps1` (add `-Remove` to delete it). Target: `wscript.exe "<project>\scripts\launch.vbs"`, icon: `public\assets\icon.ico`, working dir: project root. `launch.vbs` starts Electron when `node_modules\electron\dist\electron.exe` exists; otherwise it opens Microsoft Edge in `--app` mode against `http://127.0.0.1:4319`, starting a hidden server on 4319 first if nothing answers `/api/status` (reuses an already-running server). |
| `npm start` | `node scripts/start.js`. If a server already answers `http://127.0.0.1:<PORT>/api/status` with `{ ok: true }` it reuses it and just opens a window. Otherwise it hands off to Electron (which owns the server and window) — unless `LCU_FORCE_EDGE=1` — and if Electron is missing or fails it spawns `node src/server/server.js` with inherited stdio, waits for readiness, opens Edge `--app` (else the default browser) and stays in the foreground until **Ctrl+C** (the server child is killed on exit). |
| `npm run server` | `node src/server/server.js` — API + SPA on `http://127.0.0.1:4319` (or `PORT`). One initial sync, then background sync. Prints `LarpCode Usage server listening on http://127.0.0.1:4319`. |
| `npm run sync` | `node scripts/sync-once.js` — opens the ledger directly (no HTTP server), runs one sync, prints the full status as JSON and exits. |
| `npm run desktop` | `electron .` — starts the Electron main process directly. Picks the first free port in 4319–4339 (then an OS-assigned port), spawns its own private server child, opens a 1480×960 window (min 1120×740) with the app icon. A single-instance lock focuses the existing window instead of opening a second one. |
| `npm test` | `node --test "tests/*.test.js"` — 7 test files, 116 tests. |
| `npm run build:installer` | `electron-builder --win nsis --x64` — rebuilds `dist\LarpCode-Usage-Setup-<version>.exe` from the `build` block in `package.json`. Prefer `scripts\build-installer.ps1`, which also checks dependencies and disables certificate auto-discovery for the unsigned build. |

Electron's renderer runs sandboxed with `contextIsolation: true`, `nodeIntegration: false`; new windows, webviews and navigation away from the local origin are denied.

## Configuration

### Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4319` | Port for `npm run server` and the `npm start` fallback server. The Electron shell ignores it and probes 4319–4339 itself. |
| `LARPCODE_DB` | _(unset)_ | Explicit path to a LarpCode `opencode.db`. Highest-priority source override. |
| `LARPCODE_USAGE_DATA_DIR` | `<project>\data` | Directory holding `ledger.sqlite` and `settings.json`. The installed app sets it to `%APPDATA%\LarpCode Usage\data`. |
| `LCU_FORCE_EDGE` | _(unset)_ | Set to `1` to make `npm start` skip Electron and use the Node server + Edge `--app` path. |

### Source resolution order

1. `LARPCODE_DB` environment variable.
2. `dataSourcePath` in `data\settings.json` (when non-empty).
3. First existing file among the auto-detect candidates:

   1. `%APPDATA%\ai.larpcode.desktop\xdg\data\opencode\opencode.db`  ← default on this machine
   2. `%XDG_DATA_HOME%\opencode\opencode.db`
   3. `%APPDATA%\opencode\opencode.db`
   4. `%LOCALAPPDATA%\opencode\opencode.db`
   5. `~/.local/share/opencode/opencode.db`

### `data\settings.json`

| Field | Default | Meaning |
|---|---|---|
| `dataSourcePath` | `""` | Explicit source DB path. Empty = auto-detect. (`LARPCODE_DB` still wins.) |
| `budgets.sessionTokens` | `250000000` | Local budget for the current 5-hour session window. Integer ≥ 0; `0` = no limit. |
| `budgets.weeklyTokens` | `1000000000` | Local budget for the current weekly window. Integer ≥ 0; `0` = no limit. |
| `budgets.dailyTokens` | `0` | Optional daily local budget. `0` = off (the day bar is hidden on Overview and shown as "No limit" on Usage). |
| `weeklyResetDay` | `1` | Weekly reset weekday: `0` = Sunday, `1` = Monday … `6` = Saturday. |
| `weeklyResetHour` | `0` | Weekly reset hour, `0`–`23`, local time. |
| `theme` | `"light"` | `light`, `dark` or `system` (follows `prefers-color-scheme`). |
| `refreshSeconds` | `20` | Integer `5`–`3600`. Background sync cadence on the server and status-poll cadence in the UI. |

- `GET /api/settings` also returns the computed `resolvedSourcePath`, `autoDetectedPath` and `ledgerPath`.
- `PUT /api/settings` accepts a partial object, deep-merges `budgets`, validates every field and persists atomically (temp file + rename). Invalid input returns `400` with `code: "bad_request"` and changes nothing. An invalid or corrupt `settings.json` on disk is healed to defaults on init (valid fields survive).
- Settings live in the data directory (`data\` by default, or `LARPCODE_USAGE_DATA_DIR`).

### Where things are stored

| Thing | Location |
|---|---|
| LarpCode source DB (read-only) | `%APPDATA%\ai.larpcode.desktop\xdg\data\opencode\opencode.db` |
| Ledger | `<data dir>\ledger.sqlite` (plus `-wal` / `-shm` while open) |
| Settings | `<data dir>\settings.json` |
| Data dir — dev / `npm run server` | `<project>\data` (or `LARPCODE_USAGE_DATA_DIR`) |
| Data dir — installed app | `%APPDATA%\LarpCode Usage\data` — the packaged shell always sets `LARPCODE_USAGE_DATA_DIR` to `<userData>\data`; kept on uninstall |
| Electron user data | `%APPDATA%\LarpCode Usage` — Chromium profile/cache created by Electron for both dev and installed runs (dev app data still lives in `<project>\data`) |
| Edge fallback profile | `%LOCALAPPDATA%\LarpCodeUsage\edge-profile` |
| Hidden server log (shortcut Edge fallback) | `%LOCALAPPDATA%\LarpCodeUsage\server.log` |

## API reference

Base URL: `http://127.0.0.1:4319`. All endpoints are same-origin JSON unless noted. `range` is `all | 30d | 7d | today`; `period` is `24h | 7d | all` (rolling, from `now`). Token objects always have the shape `{ input, output, reasoning, cacheRead, cacheWrite, total }`.

| Method & route | Purpose | Key parameters |
|---|---|---|
| `GET /api/status` | App info, server time zone, source DB state (path, exists, readable, error, counts, first/last event, last sync time/duration/error, `syncing`, `syncStartedAt`), ledger counts and size, `signature` (`records:lastSyncAt:lastEventAt:syncingFlag`), and the full settings object. | — |
| `GET /api/settings` | Current settings plus `resolvedSourcePath`, `autoDetectedPath`, `ledgerPath`. | — |
| `PUT /api/settings` | Partial update of settings (deep-merges `budgets`), validates, persists, reschedules background sync and re-syncs if the source path changed; waits up to 3000 ms for that sync, then returns while it continues in the background. Returns the updated settings. | JSON body (≤ 64 KB): any of `dataSourcePath`, `budgets`, `weeklyResetDay`, `weeklyResetHour`, `theme`, `refreshSeconds`. |
| `POST /api/sync` | Force-triggers and awaits a fresh sync, then returns `{ ok: true, status }` with the fresh status payload. | — |
| `GET /api/overview` | Headline totals for the range, daily/hourly/weekday-hour series, all-history activity calendar + streaks, current limit rows (`windows.session/week/day`), attribution (models, main vs subagent, agents, projects) and insights. | `range` (default `all`) |
| `GET /api/usage` | Current limits, **all** 5-hour windows (newest first) and weekly buckets (global), period attribution (categories, agents, models, projects, top tools), insights, `totalTokens`, `recordedCost`. | `period=24h\|7d\|all` (default `24h`) |
| `GET /api/activity` | All-history daily series, 24-hour histogram, 168-cell weekday × hour grid, streaks, peaks and totals. | — |
| `GET /api/activity/day` | One-day breakdown: totals, models, agents, projects, top tools, sessions and 24 hourly buckets (zeros if the day has no data). | `date=YYYY-MM-DD` (required; `400` if invalid) |
| `GET /api/sessions` | Session list with per-session tokens, prompts, errors, tool calls, models/agents, duration and `active` flag. | `range` (default `all`), `q` (case-insensitive substring over title/id/agent/project/models), `sort=recent\|tokens\|duration\|messages\|prompts\|errors\|title` (default `recent`), `filter=all\|root\|subagent`, `project=<projectId>\|all` |
| `GET /api/sessions/:id` | Session detail: summary, `children`, `parent`, chronological `records` (each with tools), attribution (`models`, `agents`, `tools`), all-time totals and `promptTimes`. `404` if unknown, `400` if the id is malformed. | path parameter `:id` |
| `GET /api/models` | Per-model tokens, share, records, sessions, cost, avg duration/TTFT, output tok/s, cache-hit rate, variants, first/last seen; `tokenMix`, `byAgent`, `byVariant`, `finishReasons`, `dailyByModel`, `totals`. | `range` (default `all`) |
| `GET /api/tools` | Tool table (calls, errors, running, responses, tokens, shares, sessions), categories, per-agent metrics, main vs subagent, skills, MCP tools, `dailyCalls`, `totals`. | `range` (default `all`) |
| `GET /api/records` | Paginated records matching filters, `filteredTotals` over all matches, and whole-ledger `facets` (agents, projects, models, finishes). | `range`, `date=YYYY-MM-DD` (overrides range), `q`, `agent`, `project` (projectId), `model`, `finish`, `errors=1`, `session`, `sort=createdAt\|tokens\|duration\|output\|ttft\|tools` (default `createdAt`), `dir=desc\|asc` (default `desc`), `page` (default 1), `pageSize` (1–200, default 50) |
| `GET /api/export` | File download (`Content-Disposition: attachment`). See [Exports](#exports). | `type=records\|daily\|sessions` (default `records`), `format=csv\|json` (default `csv`), plus the records filters (`range`, `date`, `q`, `agent`, `project`, `model`, `finish`, `errors`, `session`) for `type=records`; `range` for `type=sessions`; `daily` ignores filters |

Notes:

- `range=today` is local midnight → now; `7d` = 6 days before today 00:00 → now; `30d` = 29 days before today 00:00 → now; `all` = no lower bound.
- `records.page` is clamped to `1..totalPages` (`totalPages` is at least 1); out-of-range pages return the last page. Invalid enum values and malformed query parameters return `400`.
- Unknown `/api/...` paths return `404`; unsupported methods return `405` with an `Allow` header. Non-API `GET` requests without a file extension fall back to `public/index.html` (SPA routing).

### Errors, status codes and limits

```json
{ "error": { "code": "bad_request | not_found | internal", "message": "..." } }
```

| Status | `code` | When |
|---|---|---|
| `400` | `bad_request` | Invalid query enum/date/number, malformed JSON, invalid settings value. |
| `404` | `not_found` | Unknown API route or session id not in the ledger. |
| `405` | `bad_request` | Wrong HTTP method (response carries `Allow`). |
| `413` | `bad_request` | Request body larger than 64 KB. |
| `500` | `internal` | Unexpected server error (details are logged, not returned). |

- **Loopback only:** the server always binds `127.0.0.1`.
- **Security headers on every response:** `Content-Security-Policy: default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self' data:`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`. JSON and downloads also send `Cache-Control: no-store`.
- **Request body limit:** 64 KB (JSON).

## Exports

`GET /api/export` returns every matching row (no pagination) as UTF-8 CSV or JSON. Download name: `larpcode-usage-<type>-<YYYY-MM-DD>.<csv|json>`.

- **CSV:** RFC 4180 (quoted fields, doubled quotes), CRLF line endings, header row first. Timestamps are ISO 8601 UTC strings.
- **JSON:** `{ "exportedAt": <ms>, "type": "...", "range": "...", "filters": { ... }, "count": n, "rows": [ ... ] }`. `*_at` fields inside rows are ISO strings; durations, counts and tokens are numbers.
- **Never exported:** prompt text, reasoning text, assistant text, tool input or tool output. The `tools` field carries only tool names, status and category (plus skill name for `skill` calls).

| `type` | One row per | Columns |
|---|---|---|
| `records` (default) | assistant response | `id, session_id, session_title, project, path, agent, session_agent, is_subagent, model, variant, provider, created_at, completed_at, duration_ms, ttft_ms, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write, tokens_total, cost, finish, has_error, error_type, tool_count, tools, output_tps` — `tools` is a JSON array string |
| `daily` | local day (contiguous, including zero-activity gap days) | `date, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write, tokens_total, records, sessions, prompts, cost, errors, tool_calls` |
| `sessions` | session | `id, title, project, path, parent_id, is_subagent, agent, models, records, prompts, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write, tokens_total, cost, errors, tool_calls, started_at, ended_at, duration_ms, created_at, updated_at, archived` — `models` is pipe-joined |

In the UI, **Records** exposes "Export CSV" / "Export JSON" plus "Daily CSV" and "Sessions CSV"; **Activity** and **Sessions** add day and session exports; all are plain same-origin download links.

## Privacy and security

- **Loopback only.** The HTTP server binds `127.0.0.1` exclusively; nothing listens on LAN interfaces (covered by tests).
- **Read-only source.** LarpCode's DB is opened with `readOnly: true` and `PRAGMA busy_timeout = 5000`; the app never writes to it.
- **Content Security Policy** `default-src 'self'` (plus `img-src data:`, `style-src 'unsafe-inline'`, `font-src 'self' data:` for bundled fonts and local inline styles/SVG), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` on every response.
- **No external network at runtime.** No CDNs, remote fonts, telemetry, analytics or update checks. The three UI fonts (Fraunces, Instrument Sans, JetBrains Mono) are bundled locally in `public\assets\fonts\`; the frontend is local static files; the CSP blocks off-origin loads; tests scan `src/` and `scripts/` for non-loopback URLs.
- **No sensitive text is copied.** Prompts, reasoning, assistant text, tool inputs and tool outputs are never written to the ledger, never returned by the API, and never exported. The ledger stores `prompts` as `(id, session_id, created_at)` timestamps only.
- **Canary tests.** Test fixtures embed unique canary strings in prompt/reasoning/tool-output fields and assert they appear in no API response, export body, or raw ledger file (including `-wal`/`-shm` bytes).
- **Path traversal guards.** Static file serving resolves and validates paths under `public/`; traversal probes, encoded traversals, malformed session ids and CRLF attempts in export filenames/enums are rejected (`400`/`404`, JSON errors).
- **Body limit.** JSON request bodies are capped at 64 KB (`413` beyond that).
- **Electron hardening.** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`; popups, webviews and navigation to any other origin are blocked; single-instance lock; the API child process is killed on quit.
- **No secrets stored.** The app has no accounts, tokens or API keys; settings hold only paths, budgets, reset timing, theme and refresh cadence.

## Project structure

```
larpcode-usage/
├─ LICENSE                    MIT License
├─ .gitignore                 excludes node_modules, dist, data, SQLite files, logs
├─ .github/workflows/test.yml CI: npm test on windows-latest + Node 24
├─ package.json               scripts (start/server/desktop/test/sync/build:installer), electron-builder build block, Node ≥ 24
├─ DESIGN.md                  design system: Vermilion Almanac tokens, typography, layout, components, charts
├─ PRODUCT.md, CONTRACT.md    product brief and authoritative build contract
├─ docs/                      ART-DIRECTION.md (v2 art direction), INSTALLER.md (Windows installer), BACKEND-MODULE.md, surface-overview.md
├─ src/
│  ├─ server/
│  │  ├─ ledger.js            read-only source reader + WAL ledger, settings, tool extraction, sync core
│  │  ├─ sync-worker.js       node:worker_threads sync worker (runs syncLedgerFile off the HTTP event loop)
│  │  ├─ analytics.js         SQL/JS analytics: overview, usage, activity, sessions, models, tools, records, exports
│  │  └─ server.js            node:http API + static SPA serving, validation, security headers, sync coordinator + timer
│  └─ desktop/
│     └─ main.js              Electron main: port probe, private server child, hardened window, single instance, packaged data dir
├─ scripts/
│  ├─ start.js                npm start launcher (reuse → Electron → server + Edge fallback)
│  ├─ sync-once.js            npm run sync (one-shot sync, prints status JSON)
│  ├─ launch.vbs              Desktop shortcut launcher (Electron, else hidden server + Edge --app)
│  ├─ install.ps1             creates/removes the "LarpCode Usage" Desktop shortcut (dev)
│  └─ build-installer.ps1     npm run build:installer wrapper: dependency check, unsigned build, artifact check + SHA256
├─ public/
│  ├─ index.html              static shell (#rail, #topbar, #view, #statusbar, #drawer-root, #toasts), font preloads
│  ├─ assets/                 favicon.svg, logo.svg, icon.ico, icon.png
│  │  └─ fonts/               8 bundled woff2: Fraunces (latin, latin-ext, italic) × Instrument Sans × JetBrains Mono
│  ├─ styles/
│  │  ├─ tokens.css           all color/type/radius/spacing/shadow/motion tokens (light + dark)
│  │  ├─ base.css             @font-face declarations + base classes: buttons, cards, tiles, badges, tables, forms, states, banners
│  │  ├─ shell.css            rail, topbar, view, statusbar, drawer, toasts, update pulse, responsive shell
│  │  ├─ charts.css           chart primitive styles (.dot-cal, .hour-dots, .heat-grid, .col-chart, …)
│  │  └─ pages/*.css          one prefix-scoped stylesheet per page (ov-, us-, ac-, se-, mo-, tl-, rc-, st-)
│  └─ js/
│     ├─ core.js              ES-module runtime: router, shell chrome, theme, drawer/toast, format helpers, API client
│     ├─ icons.js             53 authored 1.6px-stroke inline SVG icons
│     ├─ charts.js            8 dependency-free chart primitives (dot calendar … sparkline)
│     └─ pages/*.js           one module per page exporting render(container, ctx)
├─ tests/                     node --test suites: api, security, ledger, analytics, frontend, desktop, startup-sync (+ helpers.js, fixtures.js)
├─ dist/                      build output, not committed: LarpCode-Usage-Setup-1.0.0.exe (+ .blockmap), win-unpacked/, builder-debug.yml
└─ data/                      dev runtime only, not committed (created on first run): ledger.sqlite, settings.json
```

## Testing

```powershell
npm test
```

Runs `node --test "tests/*.test.js"` on Node's built-in test runner: **7 test files, 116 tests**. Every test uses temp directories, a temp `LARPCODE_DB`, a temp data directory and port `0` — the real ledger and real LarpCode database are never touched.

GitHub Actions runs the same suite on `windows-latest` with Node 24 for every push to `main` and every pull request (`.github/workflows/test.yml`; no `npm install` is needed because the tests use only Node built-ins).

| File | Tests | Covers |
|---|---|---|
| `tests/analytics.test.js` | 34 | `rangeBounds`, `buildWindows`, `limitRows` (pace, projection, `exhaustsAt`, inactive session, disabled daily budget); every endpoint builder against the fixture ledger; empty-ledger behavior; CSV (CRLF, headers, rows, filters, zero matches) and JSON exports; canary-free bodies; repeatable results. |
| `tests/api.test.js` | 15 | Every HTTP route and its contract shape; range/period/date validation; sessions filters/search/sort/detail; records sorting, pagination and clamping; export downloads; settings GET/partial PUT/persistence and rejection of invalid input; `POST /api/sync` idempotency; missing source keeps history readable; static files and SPA fallback. |
| `tests/ledger.test.js` | 24 | Initialization and defaults; message-level token sums and per-bucket totals; session parent links and prompt counts; tool-call extraction across 8 categories; error records; qualifying-row filter; idempotent re-sync; WAL mode and canary-free DB bytes; settings merge, atomic persistence, validation and healing; source precedence (`LARPCODE_DB` > settings > auto-detect); missing/broken source retains history; `close()` idempotency. |
| `tests/security.test.js` | 9 | Security headers on API, static, error and export responses; JSON `404`/`405`; static path-traversal probes; malformed and encoded session ids; `413` oversized body limit; asset existence and MIME types; canary leaks across API, exports and raw SQLite; loopback-only binding; export parameter CRLF header-injection attempts. |
| `tests/frontend.test.js` | 15 | `index.html` references and shell ids; all 8 page modules (ESM syntax, export `render`, allowed imports, no raw `fetch`); CSS brace balance, no `@import`, no raw hex outside `tokens.css`, page-prefix scoping; emitted classes exist; icon names resolve; exactly the 8 chart exports (empty/sample inputs render on a DOM stub); `core.js` export surface, routing/boot hooks and skip link; no prompt/reasoning field references in frontend source; syncing labels (`Syncing first time…`, `Syncing…`, `Importing LarpCode DB…`), 2 s fast poll while `source.syncing === true`, and offline-banner suppression while syncing. |
| `tests/desktop.test.js` | 10 | `node --check` on desktop, scripts and server JS (including `src/server/sync-worker.js`); PowerShell parse of `install.ps1`; `launch.vbs` structure; `package.json` contract (main, scripts, version, engines, Electron devDependency); shortcut read-back (only when a `LarpCode Usage` Desktop shortcut exists on the machine — skipped otherwise) accepts exactly the dev launcher (`wscript.exe` + `launch.vbs` + `icon.ico` + repo workdir) OR the installed app (`%LOCALAPPDATA%\Programs\LarpCode Usage\LarpCode Usage.exe`, empty args or `<exe>,0` or installed `icon.ico`, workdir exe folder, exe exists); Electron port range 4319–4339, single-instance lock, `ELECTRON_RUN_AS_NODE`; `start.js` Edge fallback and `PORT` handling; `sync-once.js`; no non-loopback URLs in `src/` or `scripts/`. |
| `tests/startup-sync.test.js` | 9 | Listen-before-first-sync; event-loop responsiveness during sync; coalesced manual syncs + fingerprint skip; settings path-change grace (3000 ms); worker crash + respawn; queued follow-up latest-path-wins; close mid-sync + ledger reopen; `syncLedgerFile` parity/failure meta. |

## Troubleshooting

**Port already in use**
- The Electron shell and `npm start` (Electron path) probe **4319–4339** for a free loopback port, then fall back to an OS-assigned port, so a busy 4319 does not block them.
- `npm run server` and the `npm start` fallback server use `PORT` (default 4319). On conflict the server exits with `[larpcode-usage] Failed to start: port 4319 is already in use. Set PORT to a different port.` — set `PORT`, e.g. `$env:PORT=4325; npm run server`.
- The Desktop shortcut's Edge fallback is fixed to 4319. If a *LarpCode Usage* server already answers on 4319 it is reused; if an unrelated program owns 4319, the fallback reports that the local server did not respond and points to `server.log`.

**"Source unavailable — showing the saved ledger"**
- This banner (plus a muted status dot in the rail) means the LarpCode DB is missing, locked, or unreadable. The dashboard keeps serving ledger history.
- During the first import (before a first sync has finished, so `source.readable` is still `false`) the UI shows `Syncing first time…` / `Importing LarpCode DB…` instead of the offline banner; the banner is suppressed while `source.syncing === true`. Settings shows `Reading the LarpCode database for the first time…` / `Checking the LarpCode database…` with a `Syncing…` badge.
- Open **Settings → Data source**, check *Resolved source path* and the error text. Set an explicit source path (or clear it to auto-detect), click **Save changes** (saving a changed path triggers a re-sync), or press **Sync now** / **Refresh**.
- Default location: `%APPDATA%\ai.larpcode.desktop\xdg\data\opencode\opencode.db`. Check that LarpCode has run at least once on this machine/account.

**Windows SmartScreen / Edge fallback**
- The installer `dist\LarpCode-Usage-Setup-1.0.0.exe` is unsigned, so SmartScreen may show "Windows protected your PC" — click **More info → Run anyway**.
- The dev shortcut runs `wscript.exe` with `scripts\launch.vbs`; SmartScreen or your antivirus may warn about an unknown script launcher — allow it if you trust the local folder.
- Without Electron installed, the app opens in Microsoft Edge `--app` mode using an isolated profile in `%LOCALAPPDATA%\LarpCodeUsage\edge-profile`. If Edge is missing too, the launcher shows a message box with instructions.
- To force the Edge path from the terminal use `$env:LCU_FORCE_EDGE=1; npm start`. To use the Electron shell, run `npm install` once.

**Reset data**
- Close LarpCode Usage first (SQLite files are locked while the server runs).
- Delete the data folder — `data\` for dev/server runs (or your `LARPCODE_USAGE_DATA_DIR`), `%APPDATA%\LarpCode Usage\data` for the installed app. This is safe: `ledger.sqlite` is rebuilt from the read-only source on the next sync (the next app launch or `npm run sync`), and settings reset to defaults.
- Delete only `data\settings.json` to reset settings while keeping the ledger; delete only `ledger.sqlite*` to rebuild history while keeping settings.

**Where logs go**
- `npm run server` / `npm start` (server fallback): the terminal — startup line, sync errors and request errors are printed there with a `[larpcode-usage]` prefix.
- Hidden server started by the Desktop shortcut's Edge fallback: `%LOCALAPPDATA%\LarpCodeUsage\server.log` (stdout + stderr appended).
- Electron (dev and installed app): the main process captures its server child's stdout/stderr and shows the tail in the in-window error page if the server fails to start or stops; there is no dedicated log file. Run `npm start` or `npm run server` in a terminal for visible output.
- `npm run sync`: errors are printed to stderr (`sync-once failed: …`); on success stdout is the status JSON.

## Uninstall

### Installed app (Windows installer)

1. Open **Settings → Apps → Installed apps → LarpCode Usage → Uninstall** (or run `Uninstall LarpCode Usage.exe` from the install folder, default `%LOCALAPPDATA%\Programs\LarpCode Usage\`). This removes the app files, the uninstall registry entry and the Desktop + Start Menu shortcuts.
2. Silent uninstall (adjust the path to your install folder):

   ```powershell
   Start-Process -FilePath 'C:\Some\Folder\LarpCodeUsage\Uninstall LarpCode Usage.exe' -ArgumentList '/currentuser', '/S' -Wait
   ```

3. **User data is kept by design** (`deleteAppDataOnUninstall: false`): `%APPDATA%\LarpCode Usage\data` still holds `ledger.sqlite` and `settings.json`, so reinstalling or upgrading preserves history and settings. Delete `%APPDATA%\LarpCode Usage` manually if you want it gone.

### Development / project shortcut

1. Delete the Desktop shortcut (or run `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install.ps1 -Remove`).
2. Delete the cloned project folder.
3. Delete Electron user data: `%APPDATA%\LarpCode Usage`.
4. Optional: delete `%LOCALAPPDATA%\LarpCodeUsage` (Edge `--app` profile and hidden-server log).

LarpCode's own database was only ever read, so nothing needs to be cleaned there.

## Contributing

Issues and pull requests are welcome at [`sanketh-l/larpcode-usage`](https://github.com/sanketh-l/larpcode-usage).

1. Fork the repo and create a branch.
2. Run `npm install` once (Node.js ≥ 24, Windows) and `npm test` — all 116 tests should pass.
3. Keep the invariants intact: loopback-only server, read-only source DB, no prompt/reasoning/tool text stored or logged, no external runtime network calls, CSP unchanged, `scripts/sync-once.js` and synchronous `Ledger.prototype.syncNow()` untouched.
4. Update `README.md` (and the relevant doc under `docs/`) when behavior, API shapes or setup steps change.

## License

[MIT](LICENSE) © 2026 LarpCode.

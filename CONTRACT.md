# LarpCode Usage — Build Contract (authoritative)

Project root: the repository root (e.g. `C:\Users\<you>\larpcode-usage`). Node 24 CommonJS backend, browser ES modules frontend, Electron shell. **No network calls at runtime.** All code and UI copy in English.

Read `PRODUCT.md` first. Do not edit files outside your assigned ownership. If the contract must change, report to the orchestrator; never unilaterally change it.

## 1. File ownership map

```
package.json                      orchestrator (done)
PRODUCT.md, CONTRACT.md, docs/    orchestrator
src/server/ledger.js              Lane A employee (ledger)
src/server/analytics.js           Lane B employee (analytics)
src/server/server.js              Lane B employee (api)
public/index.html                 Foundation employee (core-runtime)
public/styles/tokens.css          Foundation employee (visual)
public/styles/base.css            Foundation employee (visual)
public/styles/shell.css           Foundation employee (visual)
public/styles/pages/*.css         page employees (overview, usage, activity, sessions, models, tools, records, settings)
public/js/icons.js                Foundation employee (core-runtime)
public/js/core.js                 Foundation employee (core-runtime)
public/js/charts.js               Foundation employee (core-runtime)
public/js/pages/overview.js       page employee
public/js/pages/usage.js          page employee
public/js/pages/activity.js       page employee
public/js/pages/sessions.js       page employee
public/js/pages/models.js         page employee
public/js/pages/tools.js          page employee
public/js/pages/records.js        page employee
public/js/pages/settings.js       page employee
public/assets/*                   Lane C assets employee
src/desktop/main.js               Lane E desktop employee
scripts/launch.vbs, install.ps1, start.js   Lane E desktop employee
tests/*                           Lane F test employees
README.md, DESIGN.md              docs employees
```

## 2. Data semantics (non-negotiable)

- **Source of truth = message-level assistant responses**, not `session_v2` totals (those are stale/incomplete: ~39.7M vs 169.9M at first snapshot).
- Source DB default: `%APPDATA%\ai.larpcode.desktop\xdg\data\opencode\opencode.db` (strictly read-only via `node:sqlite` `DatabaseSync(path, { readOnly: true })`, `PRAGMA busy_timeout=5000`). Override order: env `LARPCODE_DB` → settings `dataSourcePath` → auto-detect list below.
- Auto-detect candidates (first existing file): `%APPDATA%/ai.larpcode.desktop/xdg/data/opencode/opencode.db`, `%XDG_DATA_HOME%/opencode/opencode.db`, `%APPDATA%/opencode/opencode.db`, `%LOCALAPPDATA%/opencode/opencode.db`, `~/.local/share/opencode/opencode.db`. Use `os.homedir()` / env vars; normalize paths.
- App data dir: env `LARPCODE_USAGE_DATA_DIR` or `<projectRoot>/data`. Files: `data/ledger.sqlite`, `data/settings.json`.
- **Never** copy prompt text, reasoning text, assistant text, tool input commands, or tool output into the app ledger or API responses. Allowed per record: ids, timestamps, model/provider/variant, agent, token counts, cost, finish, error type/status, tool call **names/status/category** (+ skill name when the tool is `skill`).
- Token buckets: `input`, `output`, `reasoning`, `cacheRead` (from `tokens.cache.read`), `cacheWrite` (from `tokens.cache.write`). `total = input + output + reasoning + cacheRead + cacheWrite`.
- Records = assistant messages where `data.tokens` exists OR `data.finish` exists OR `data.error` exists (skip messages with none of these, e.g. still-streaming shells). Error records with no tokens are kept with 0 tokens and `hasError=1`.
- Timestamps: ms epoch. `createdAt = data.time.created ?? row.time_created`; `completedAt = data.time.completed ?? null`; `firstTokenAt = data.time.firstToken ?? null`. `durationMs = completedAt>=createdAt ? completedAt-createdAt : null`; `ttftMs = firstTokenAt>=createdAt ? firstTokenAt-createdAt : null`.
- `agent = data.agent || session.agent || 'unknown'`. `model = data.model?.id || 'unknown'`; `provider = data.model?.providerID || 'unknown'`; `variant = data.model?.variant || 'default'`.
- `finish = data.finish || (data.error ? 'error' : 'incomplete')`. `hasError = !!(data.error || data.finish === 'error')`. `errorType = data.error?.type || (data.finish === 'error' ? 'error' : null)`. `errorStatus = data.error?.status ?? null`.
- `cost = Number(data.cost) || 0` (recorded by LarpCode; free model = 0).
- Project display name from path: `os.homedir()` (normalized, case-insensitive on win32) → `Home`; otherwise last non-empty path segment; fallback `Unknown project`. Keep raw `projectId` + full `projectPath`.
- Timezone: server local timezone for day/hour/weekday buckets. Date key `YYYY-MM-DD`.

### 2.1 Tool extraction

For every `content` part with `type === 'tool'`:
`{ name: part.name || 'unknown', status: normalizedStatus, category, skill? }`
- `status`: `part.state?.status` string lowercased; normalize `pending|streaming` → `running`; missing → `unknown`.
- `skill`: only when `name === 'skill'` and `typeof part.state?.input?.name === 'string'` → that string.
- category mapping (first match):
  - `shell`: `shell`, `bash`
  - `files`: `read`, `write`, `edit`, `multiedit`, `glob`, `grep`, `apply_patch`, `patch`, `lsp`, `todowrite`, `todoread`, `list`, `ls`
  - `agents`: `subagent`, `task`
  - `skills`: `skill`
  - `web`: `webfetch`, `websearch`, `fetch`, `browser`
  - `code`: `execute`
  - `mcp`: any name containing `_` or starting `mcp__` not matched above (`second-brain_search` → mcp)
  - `other`: everything else (`question`, etc.)
- `tool_calls` stored as JSON text array of these objects.

## 3. Ledger schema (`src/server/ledger.js`)

Exports (CommonJS): `class Ledger { constructor({ dataDir, now? }); init(); syncNow(); getStatus(); getSettings(); updateSettings(partial); resolvedSourcePath(); autoDetectedPath(); close(); db; ledgerPath; dataDir; }` plus `module.exports.DEFAULTS`.

`data/settings.json` defaults:
```json
{ "dataSourcePath": "", "budgets": { "sessionTokens": 250000000, "weeklyTokens": 1000000000, "dailyTokens": 0 }, "weeklyResetDay": 1, "weeklyResetHour": 0, "theme": "light", "refreshSeconds": 20 }
```
`updateSettings(partial)` deep-merges `budgets`, validates: token budgets finite integers ≥ 0 (0 = no budget), `weeklyResetDay` integer 0–6 (0=Sun), `weeklyResetHour` integer 0–23, `theme` in `light|dark|system`, `refreshSeconds` integer 5–3600, `dataSourcePath` string (empty = auto). Throws `Error` with `.code='BAD_REQUEST'` on invalid input. Persists atomically (write temp + rename). Creates dataDir if missing.

SQLite schema in `data/ledger.sqlite` (WAL mode):
```sql
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, project_id TEXT, project_name TEXT, project_path TEXT, parent_id TEXT,
  title TEXT, slug TEXT, agent TEXT, model TEXT, directory TEXT,
  created_at INTEGER, updated_at INTEGER, archived INTEGER DEFAULT 0, prompts_count INTEGER DEFAULT 0, synced_at INTEGER
);
CREATE TABLE IF NOT EXISTS records (
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, project_id TEXT, project_name TEXT, project_path TEXT,
  session_title TEXT, session_agent TEXT, session_parent_id TEXT,
  agent TEXT, model TEXT, provider TEXT, variant TEXT,
  created_at INTEGER NOT NULL, completed_at INTEGER, first_token_at INTEGER,
  tokens_input INTEGER DEFAULT 0, tokens_output INTEGER DEFAULT 0, tokens_reasoning INTEGER DEFAULT 0,
  tokens_cache_read INTEGER DEFAULT 0, tokens_cache_write INTEGER DEFAULT 0, tokens_total INTEGER DEFAULT 0,
  cost REAL DEFAULT 0, duration_ms INTEGER, ttft_ms INTEGER,
  finish TEXT, has_error INTEGER DEFAULT 0, error_type TEXT, error_status INTEGER,
  tool_calls TEXT DEFAULT '[]', synced_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_records_created ON records(created_at);
CREATE INDEX IF NOT EXISTS idx_records_session ON records(session_id);
CREATE TABLE IF NOT EXISTS prompts (id TEXT PRIMARY KEY, session_id TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_prompts_session ON prompts(session_id);
CREATE INDEX IF NOT EXISTS idx_prompts_created ON prompts(created_at);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
```
Source queries: `project(id, worktree, name)`, `session_v2(id, project_id, parent_id, title, slug, directory, agent, model, time_created, time_updated, time_archived)`, `session_message` `type='user'` → prompts, `type='assistant'` → records. Upsert sessions/prompts/records inside a transaction; never auto-delete ledger rows when source rows vanish (durable history). `prompts_count` updated from prompts table. Records keep fallback copies of project/session metadata AND analytics must `LEFT JOIN sessions s ON s.id = r.session_id` and prefer `COALESCE(s.title, r.session_title)`, `COALESCE(s.parent_id, r.session_parent_id)`, `COALESCE(s.project_id, r.project_id)` where appropriate.
- `meta` keys: `schema_version`, `last_sync_at`, `last_sync_duration_ms`, `last_sync_error`, `source_path`, `source_record_count`, `source_session_count`, `source_prompt_count`, `source_first_event_at`, `source_last_event_at`.
- Sync failure must not wipe ledger; store `last_sync_error`, set `readable=false`, return status. Close source DB in `finally`.
- `getStatus()` returns section 4.1 shape. `ledger.records`, `ledger.sessions`, `ledger.prompts` counts and `sizeBytes` (`fs.statSync`).

## 4. HTTP API (`src/server/server.js` + `analytics.js`)

Server: bind `127.0.0.1`, port `process.env.PORT || 4319` (allow `0` for tests), serve `public/` statically with correct MIME + SPA fallback (`index.html` for non-`/api` GET without file extension), security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, CSP `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self' data:`). JSON body limit 64 KB. On boot: ledger.init(); await sync; start background timer synced to `refreshSeconds` (reschedule when settings change; 0 not allowed). `POST /api/sync` triggers sync immediately. Log one startup line. Export `createApp({ dataDir, now })` → `{ app, ledger }` or equivalent; when run directly, start listening. Tests will import `startServer({ dataDir, port: 0 })` → `{ url, close, ledger, server }` (provide this export).

Errors: JSON `{ "error": { "code": "bad_request"|"not_found"|"internal", "message": "..." } }` with 400/404/500.

Common objects:
- `tokens = { input, output, reasoning, cacheRead, cacheWrite, total }` (all integers).
- `LimitRow = { key, label, budget, used, pct, active, startedAt, resetsAt, remainingMs, requests, tokens, burnPerHour, projected, projectedPct, exhaustsAt, paceDeltaPct }`
  - `budget` tokens (int ≥0), `used` tokens, `pct = budget>0 ? used/budget*100 : null`.
  - `session` row: 5-hour chained windows (start at first record; window = [start, start+5h); next record at/after end starts a new window). If `now` is inside the latest window, `active=true`, `used` = that window's tokens, `startedAt=start`, `resetsAt=start+5h`, `remainingMs=resetsAt-now`; else `active=false`, used 0, startedAt/resetsAt/remainingMs null, requests 0, tokens zeros.
  - `week` row: `windowStart` = most recent local datetime with `weeklyResetDay` at `weeklyResetHour` ≤ now; `resetsAt = windowStart + 7 days` (real local DST-safe: construct local date +7 days; acceptable DST-safe via Date(y,m,d+7,h,0)). `day` row: local midnight → next local midnight.
  - `burnPerHour = used / max(elapsedHours, 1/60)`; `projected = burnPerHour * totalWindowHours` (inactive session → 0); `projectedPct = budget>0 ? projected/budget*100 : null`; `exhaustsAt = budget>0 && burnPerHour>0 && projected>budget ? startedAt + budget/burnPerHour*3600000 : null`; `paceDeltaPct = budget>0 && active ? pct - elapsedPct : null` (week/day active=true; elapsedPct = elapsed/windowTotal*100).
  - Elapsed measured from window start to now (clamped ≤ window length).
- Shared helper functions belong in `analytics.js`, exported for unit tests: `buildWindows(records, settings, now)`, `limitRows(db, settings, now)`, `rangeBounds(range, now)`.

### 4.1 `GET /api/status`
```json
{
  "ok": true,
  "app": { "name": "LarpCode Usage", "version": "1.0.0", "now": 0 },
  "timezone": "Asia/Calcutta",
  "source": { "path": "", "exists": false, "readable": false, "error": null,
              "recordCount": 0, "sessionCount": 0, "promptCount": 0,
              "firstEventAt": null, "lastEventAt": null,
              "lastSyncAt": null, "lastSyncDurationMs": null, "lastSyncError": null },
  "ledger": { "path": "", "records": 0, "sessions": 0, "prompts": 0, "sizeBytes": 0 },
  "signature": "<ledger.records>:<lastSyncAt>:<source.lastEventAt>",
  "settings": { "...same shape as GET /api/settings..." }
}
```
`GET /api/settings` → `{ dataSourcePath, resolvedSourcePath, autoDetectedPath, budgets, weeklyResetDay, weeklyResetHour, theme, refreshSeconds, ledgerPath }`.
`PUT /api/settings` partial → updated full settings object (same as GET). 400 on invalid. After update, server reschedules background sync (and re-syncs if data source path changed).

### 4.2 `GET /api/overview?range=all|30d|7d|today` (default all)
Range dates local: `today` = today 00:00→now+; `7d` = 6 days before today 00:00→now+; `30d` = 29 days before today 00:00→now+; `all` = no lower bound. Filters records by `created_at`. Prompts by `created_at`. Sessions counted among records in range.
```json
{
  "range": "all", "now": 0,
  "totals": {
    "rootSessions": 0, "subagentSessions": 0, "sessions": 0,
    "prompts": 0, "messages": 0,
    "tokens": { "input": 0, "output": 0, "reasoning": 0, "cacheRead": 0, "cacheWrite": 0, "total": 0 },
    "cost": 0, "toolCalls": 0, "errors": 0, "errorRate": 0, "cacheHitRate": 0,
    "activeDays": 0, "avgResponseMs": null, "medianResponseMs": null, "avgTtftMs": null, "outputTps": null,
    "peakHour": { "hour": 17, "tokens": 0, "records": 0 },
    "favoriteModel": { "id": "deepseek-v4.1-flash-free", "tokens": 0, "records": 0, "share": 1 },
    "longestSessionMs": null,
    "mostActiveDay": { "date": "2026-12-27", "tokens": 0, "records": 0 },
    "longestStreak": 1, "currentStreak": 1
  },
  "series": {
    "daily": [ { "date": "YYYY-MM-DD", "total": 0, "tokens": { "...": 0 }, "records": 0, "prompts": 0, "sessions": 0, "cost": 0, "errors": 0, "toolCalls": 0 } ],
    "hourly": [ { "hour": 0, "total": 0, "records": 0, "prompts": 0 } ],
    "weekdayHour": [ { "weekday": 0, "hour": 0, "total": 0, "records": 0 } ]
  },
  "activity": {
    "days": [ { "date": "YYYY-MM-DD", "total": 0, "records": 0, "sessions": 0, "prompts": 0 } ],
    "firstDate": "YYYY-MM-DD", "lastDate": "YYYY-MM-DD",
    "currentStreak": 0, "longestStreak": 0, "activeDays": 0, "spanDays": 0,
    "peakDay": { "date": "YYYY-MM-DD", "total": 0, "records": 0 },
    "busiestWeekday": { "weekday": 0, "total": 0, "records": 0 }
  },
  "windows": { "session": LimitRow, "week": LimitRow, "day": LimitRow },
  "attribution": {
    "models": [ { "id": "", "tokens": 0, "records": 0, "share": 0 } ],
    "agents": [ { "agent": "", "tokens": 0, "records": 0, "share": 0 } ],
    "superagents": [ { "key": "main", "tokens": 0, "records": 0, "share": 0 } ],
    "projects": [ { "projectId": "", "label": "", "path": "", "tokens": 0, "records": 0, "sessions": 0, "share": 0 } ]
  },
  "insights": [ { "id": "", "tone": "neutral|good|warn", "title": "", "detail": "" } ]
}
```
Rules: `hourly` always 24 entries 0..23; `weekdayHour` always 168 entries (weekday 0=Sun..6=Sat × hour 0..23). `series.daily` contiguous local days: for `all` from first record date to today (empty array if no records); for other ranges from range start to today. `activity.days` always contiguous firstDate..today across ALL history (independent of range); if no records `firstDate=null,lastDate=today,days=[]`. Streaks: a day is active if ≥1 record (token>0 or any record) — use ≥1 record; currentStreak counts consecutive active days ending today (or yesterday if today has no activity yet? Use strict: ending today; if today inactive then 0). `longestSessionMs`: max over sessions (in range) of last record − first record. `outputTps = (sum(output)+sum(reasoning)) / sum(durationMs seconds)` across records with durationMs>0, null if none. `cacheHitRate = cacheRead / tokens.total` (0 if total 0). `avgResponseMs`/`avgTtftMs`/`medianResponseMs` over non-null. `toolCalls` = sum tool call parts. `sessions` = rootSessions+subagentSessions. `prompts` by timestamp in range. `insights`: 3–5 concise data-driven strings (e.g. cache-read share, subagent share, error rate if >0, peak hour, budget pace warning, free-model recorded cost). Return `[]` when no data.
Attribution sorting: tokens desc. `superagents`: always keys `main` + `subagent` (omit zeros? include present ones; if no data `[]`). share = tokens/total (0 if total 0).

### 4.3 `GET /api/usage?period=24h|7d|all` (default 24h, rolling: 24h = now−24h; 7d = now−7×24h; all = no bound)
```json
{
  "period": "24h", "now": 0,
  "limits": { "session": LimitRow, "week": LimitRow, "day": LimitRow },
  "windows": [ { "id": "5h-<start>", "start": 0, "end": 0, "tokens": 0, "requests": 0, "sessions": 0, "rootSessions": 0, "active": true, "topModel": "", "models": [ { "id": "", "tokens": 0 } ], "agents": [ { "agent": "", "tokens": 0 } ] } ],
  "weeks": [ { "start": 0, "end": 0, "tokens": 0, "requests": 0, "sessions": 0, "active": true, "topModel": "" } ],
  "attribution": {
    "categories": [ { "key": "subagent", "label": "Subagents", "tokens": 0, "records": 0, "share": 0 } ],
    "agents": [ { "agent": "", "tokens": 0, "records": 0, "share": 0 } ],
    "models": [ { "id": "", "tokens": 0, "records": 0, "share": 0 } ],
    "projects": [ { "projectId": "", "label": "", "tokens": 0, "records": 0, "share": 0 } ],
    "topTools": [ { "name": "", "calls": 0, "records": 0, "tokens": 0, "share": 0 } ]
  },
  "insights": [ { "id": "", "tone": "neutral|good|warn", "title": "", "detail": "" } ],
  "totalTokens": 0, "recordedCost": 0
}
```
- `windows`: ALL 5-hour chained windows ever, newest first. `sessions` = distinct session ids, `rootSessions` = distinct sessions with `parent_id IS NULL`. `topModel` = model id with most tokens ('' if none). `models`/`agents` sorted tokens desc. `active` = now within [start,end).
- `weeks`: ALL weekly buckets ever with ≥1 record, newest first, using weekly reset settings. `active` = now within [start,end).
- `attribution.categories`: always 4 rows in order `subagent`, `skill`, `mcp`, `other`, labels `Subagents`, `Skills`, `MCP tools`, `Other responses`. Overlapping allowed: subagent = records in child sessions; skill = records with a tool name `skill`; mcp = records with any tool `category === 'mcp'`; other = records matching none of the three. Each tokens/records/share (share= tokens/period tokens). `topTools`: top 8 by distinct records desc, tokens = tokens of responses that invoked it, share = tokens/period tokens.
- period bounds only filter attribution/insights/totalTokens; limit rows & windows/weeks are global/current.

### 4.4 `GET /api/activity`
```json
{
  "now": 0,
  "daily": [ { "date": "YYYY-MM-DD", "total": 0, "tokens": { "...": 0 }, "records": 0, "sessions": 0, "prompts": 0, "cost": 0, "errors": 0, "toolCalls": 0 } ],
  "hours": [ { "hour": 0, "total": 0, "records": 0, "prompts": 0 } ],
  "weekdayHour": [ { "weekday": 0, "hour": 0, "total": 0, "records": 0 } ],
  "streaks": { "current": 0, "longest": 0, "activeDays": 0, "spanDays": 0, "firstDate": null, "lastDate": "YYYY-MM-DD" },
  "peaks": { "busiestDay": null, "busiestHour": null, "busiestWeekday": null },
  "totals": { "tokens": { "...": 0 }, "total": 0, "records": 0, "sessions": 0, "prompts": 0, "activeDays": 0, "toolCalls": 0, "cost": 0, "errors": 0 }
}
```
`daily` contiguous firstDate..today across all history. `peaks.busiestDay = {date,total,records}`, `busiestHour = {hour,total,records}`, `busiestWeekday = {weekday,total,records}` (null if no data). `hours` 24 entries all-time. `weekdayHour` 168 entries all-time. `sessions`/`records` in `daily` are distinct sessions/records that day.

### 4.5 `GET /api/activity/day?date=YYYY-MM-DD` (400 invalid date; 200 with zeros if no data)
```json
{
  "date": "2026-12-27", "now": 0,
  "totals": { "tokens": { "...": 0 }, "total": 0, "records": 0, "sessions": 0, "prompts": 0, "cost": 0, "errors": 0, "toolCalls": 0 },
  "models": [ { "id": "", "tokens": 0, "records": 0, "share": 0 } ],
  "agents": [ { "agent": "", "tokens": 0, "records": 0, "share": 0 } ],
  "projects": [ { "projectId": "", "label": "", "tokens": 0, "records": 0, "share": 0 } ],
  "tools": [ { "name": "", "calls": 0, "tokens": 0, "records": 0 } ],
  "sessions": [ { "id": "", "title": "", "agent": "", "parentId": null, "isSubagent": false, "project": "", "tokens": { "...": 0 }, "total": 0, "records": 0, "startedAt": 0, "endedAt": 0 } ],
  "hourly": [ { "hour": 0, "total": 0, "records": 0 } ]
}
```
`hourly` always 24 entries. Lists sorted tokens desc; tools top 8 calls desc.

### 4.6 `GET /api/sessions?range=all&q=&sort=recent&filter=all&project=all`
`sort` in `recent|tokens|duration|messages|prompts|errors|title` (default recent). `filter` in `all|root|subagent`. `project` = projectId or `all`. `q` case-insensitive substring across title/id/agent/project/models.
```json
{
  "now": 0, "range": "all", "total": 0,
  "sessions": [ {
    "id": "ses_...", "title": "", "slug": "", "projectId": "", "project": "", "path": "",
    "parentId": null, "isSubagent": false, "agent": "", "model": null, "createdAt": 0, "updatedAt": 0, "archived": false,
    "startedAt": null, "endedAt": null, "durationMs": null, "records": 0, "prompts": 0,
    "tokens": { "input": 0, "output": 0, "reasoning": 0, "cacheRead": 0, "cacheWrite": 0, "total": 0 },
    "total": 0, "cost": 0, "errors": 0, "toolCalls": 0, "models": [], "agents": [], "active": false
  } ]
}
```
- For `range=all`: include **all** ledger sessions (even zero records; metrics zeros, startedAt/endedAt null). For other ranges: only sessions with ≥1 record in range; all metrics limited to range. `prompts` counted by prompt timestamps in range. `isSubagent = parentId != null` (use `COALESCE(s.parent_id, r.session_parent_id)`). `active` = endedAt != null && now−endedAt < 120000. `durationMs = endedAt−startedAt` (if both). `model` = raw session model JSON string or null (frontend parses/ignores). Sort: recent = endedAt/updatedAt desc nulls last; title asc.

### 4.7 `GET /api/sessions/:id`
```json
{
  "now": 0,
  "session": { "...same summary shape as list item...", "children": [ { "id": "", "title": "", "agent": "", "total": 0, "records": 0, "startedAt": 0, "endedAt": 0 } ] },
  "parent": { "id": "", "title": "" },
  "records": [ { "id": "", "createdAt": 0, "completedAt": 0, "durationMs": null, "ttftMs": null,
                 "agent": "", "model": "", "variant": "default", "provider": "",
                 "tokens": { "...": 0 }, "total": 0, "cost": 0, "finish": "stop", "hasError": false, "errorType": null,
                 "tools": [ { "name": "shell", "status": "completed", "category": "shell" } ], "outputTps": null } ],
  "models": [ { "id": "", "tokens": 0, "records": 0, "share": 0 } ],
  "agents": [ { "agent": "", "tokens": 0, "records": 0, "share": 0 } ],
  "tools": [ { "name": "", "calls": 0 } ],
  "totals": { "tokens": { "...": 0 }, "total": 0, "records": 0, "prompts": 0, "cost": 0, "errors": 0, "toolCalls": 0 },
  "promptTimes": [ 0 ]
}
```
Records chronological ascending. `parent` null if none. `children` all direct children in ledger (even zero records), sorted total desc. 404 if session not found. Metrics in `session` are all-time.

### 4.8 `GET /api/models?range=all|30d|7d|today`
```json
{
  "range": "all", "now": 0,
  "models": [ { "id": "", "provider": "", "tokens": { "...": 0 }, "total": 0, "share": 0, "records": 0, "sessions": 0, "cost": 0,
                "avgDurationMs": null, "avgTtftMs": null, "outputTps": null, "cacheHitRate": 0, "firstAt": 0, "lastAt": 0,
                "variants": [ { "variant": "default", "total": 0, "records": 0, "share": 1 } ] } ],
  "dailyByModel": [ { "date": "YYYY-MM-DD", "total": 0, "byModel": { "model-id": 0 } } ],
  "tokenMix": { "input": 0, "output": 0, "reasoning": 0, "cacheRead": 0, "cacheWrite": 0 },
  "byAgent": [ { "agent": "", "tokens": { "...": 0 }, "total": 0, "records": 0, "share": 0, "avgDurationMs": null, "avgTtftMs": null, "outputTps": null, "errors": 0, "sessions": 0 } ],
  "byVariant": [ { "id": "", "variant": "default", "total": 0, "records": 0, "share": 1 } ],
  "finishReasons": [ { "finish": "tool-calls", "count": 0, "total": 0, "errors": 0 } ],
  "totals": { "tokens": { "...": 0 }, "total": 0, "records": 0, "cost": 0, "errors": 0 }
}
```
`dailyByModel` contiguous same as overview daily. `byVariant.share` within variant totals across all models? Use share of grand total tokens (range). `models[].variants[].share` within model. `finishReasons` sorted count desc. Agent/model session counts distinct sessions.

### 4.9 `GET /api/tools?range=all|30d|7d|today`
```json
{
  "range": "all", "now": 0,
  "totals": { "toolCalls": 0, "records": 0, "recordsWithTools": 0, "avgToolsPerRecord": 0, "errors": 0 },
  "tools": [ { "name": "shell", "category": "shell", "calls": 0, "errors": 0, "running": 0, "records": 0, "tokens": 0, "shareCalls": 0, "shareTokens": 0, "sessions": 0 } ],
  "categories": [ { "category": "shell", "calls": 0, "share": 0 } ],
  "agents": [ { "agent": "", "tokens": { "...": 0 }, "total": 0, "records": 0, "share": 0, "avgDurationMs": null, "avgTtftMs": null, "outputTps": null, "errors": 0, "toolsPerRecord": 0, "sessions": 0 } ],
  "superagents": [ { "key": "main", "total": 0, "records": 0, "share": 0, "avgDurationMs": null, "outputTps": null, "sessions": 0, "toolsPerRecord": 0 } ],
  "skills": [ { "name": "impeccable", "calls": 0, "tokens": 0, "records": 0 } ],
  "mcp": [ { "name": "second-brain_search", "calls": 0, "tokens": 0, "records": 0 } ],
  "dailyCalls": [ { "date": "YYYY-MM-DD", "calls": 0, "errors": 0 } ]
}
```
- `records` in `totals` = all records in range; `recordsWithTools` = records with ≥1 tool call; `avgToolsPerRecord = toolCalls/records`.
- tools sorted calls desc then name; `shareCalls = calls/toolCalls`, `shareTokens = tokens/range total tokens`; tokens = sum of tokens of distinct responses invoking tool (overlap allowed); sessions distinct sessions with records invoking tool.
- categories sorted calls desc. agents/superagents share by tokens. `categories` includes only >0. `dailyCalls` contiguous same days as overview. `skills`: from tool calls with `skill` string; `mcp`: tool calls category mcp. `superagents` rows have no tokens object.

### 4.10 `GET /api/records`
Query: `range=all|30d|7d|today` (ignored if `date` given), `date=YYYY-MM-DD`, `page=1`, `pageSize=50` (1..200), `q`, `agent`, `project` (projectId), `model`, `finish`, `errors=1`, `session`, `sort=createdAt|tokens|duration|output|ttft|tools` (default createdAt), `dir=desc|asc` (default desc).
```json
{
  "now": 0, "page": 1, "pageSize": 50, "total": 0, "totalPages": 1,
  "filteredTotals": { "tokens": { "...": 0 }, "total": 0, "records": 0, "cost": 0, "errors": 0, "avgDurationMs": null },
  "records": [ {
    "id": "msg_...", "sessionId": "ses_...", "sessionTitle": "", "projectId": "", "project": "", "path": "",
    "sessionAgent": "", "agent": "", "isSubagent": false,
    "model": "", "variant": "default", "provider": "",
    "createdAt": 0, "completedAt": null, "durationMs": null, "ttftMs": null,
    "tokens": { "input": 0, "output": 0, "reasoning": 0, "cacheRead": 0, "cacheWrite": 0, "total": 0 },
    "total": 0, "cost": 0, "finish": "", "hasError": false, "errorType": null,
    "tools": [ { "name": "", "status": "", "category": "" } ], "outputTps": null
  } ],
  "facets": {
    "agents": [ { "value": "", "count": 0 } ],
    "projects": [ { "value": "projectId", "label": "", "count": 0 } ],
    "models": [ { "value": "", "count": 0 } ],
    "finishes": [ { "value": "", "count": 0 } ]
  }
}
```
- `filteredTotals` over ALL rows matching filters (not just page). `totalPages = max(1, ceil(total/pageSize))`; page clamped 1..totalPages. Out-of-range page returns last page.
- `q` case-insensitive substring across record id, session id, session title, project label, agent, sessionAgent, model, finish, tool names.
- `errors=1|true` → only has_error=1. `finish` exact match. `agent` = record agent. `project` = projectId. `session` = session id.
- Sorting: tokens → tokens_total; duration → duration_ms; output → tokens_output+tokens_reasoning; ttft → ttft_ms; tools → tool count. NULLs last. Secondary `created_at DESC, id ASC` for deterministic paging.
- `facets` computed over the whole ledger (unfiltered) sorted count desc; include counts >0. `outputTps = durationMs>0 ? (output+reasoning)/(durationMs/1000) : null`.
- tools array from stored JSON, parsed; invalid JSON → [].

### 4.11 `GET /api/export`
Query: `type=records|daily|sessions` (default records), `format=csv|json` (default csv), plus records filters (`range,date,q,agent,project,model,finish,errors,session`) for `records`; `range` for `sessions`; `daily` ignores filters.
- CSV: UTF-8, RFC-4180 escaping, header row. Timestamps ISO 8601 (`new Date(ms).toISOString()`). Include all matching rows (no pagination). `Content-Disposition: attachment; filename="larpcode-usage-<type>-<YYYY-MM-DD>.<ext>"`.
- `records` columns: `id,session_id,session_title,project,path,agent,session_agent,is_subagent,model,variant,provider,created_at,completed_at,duration_ms,ttft_ms,tokens_input,tokens_output,tokens_reasoning,tokens_cache_read,tokens_cache_write,tokens_total,cost,finish,has_error,error_type,tool_count,tools,output_tps` (`tools` = JSON array string).
- `daily` columns: `date,tokens_input,tokens_output,tokens_reasoning,tokens_cache_read,tokens_cache_write,tokens_total,records,sessions,prompts,cost,errors,tool_calls`.
- `sessions` columns: `id,title,project,path,parent_id,is_subagent,agent,models,records,prompts,tokens_input,tokens_output,tokens_reasoning,tokens_cache_read,tokens_cache_write,tokens_total,cost,errors,tool_calls,started_at,ended_at,duration_ms,created_at,updated_at,archived` (`models` = pipe-joined).
- JSON: `{ "exportedAt": ms, "type": "...", "range": "...", "filters": { ... }, "count": n, "rows": [ ...objects... ] }` with ISO timestamp strings inside rows for readability (or numeric? use ISO for *_at columns, numeric for durations/tokens). Document in README.

## 5. Frontend contract

See `docs/UI-KIT.md` for design tokens, required classes, core.js/charts.js APIs, and per-page briefs. Key rules:
- `public/index.html` loads `styles/tokens.css`, `styles/base.css`, `styles/shell.css`, page CSS files, and `<script type="module" src="js/core.js">` (core imports icons/charts? No: core imports `icons.js`; pages import core helpers via `import * as UI from '../core.js'`; page files loaded dynamically by core from a static manifest). All page CSS files linked in `index.html` regardless.
- `core.js` renders shell into `#app`, registers pages, exposes `window.__larpcodeUsage = { navigate, refresh, getState }` for smoke tests, handles nav routing via `location.hash` (`#/overview`, `#/usage`, ...). Route ids: `overview`, `usage`, `activity`, `sessions`, `models`, `tools`, `records`, `settings`.
- All pages render into `<main id="view">` region; core calls page module's `render(container, ctx)` where `ctx = { navigate, openDrawer, closeDrawer, toast, refresh, getSettings, api, state }`. Page module returns nothing; attaches events to elements inside container; cleans listeners via container replacement. Page modules must be self-contained and re-render on `ctx` navigation. Core's refresh re-invokes active page `render`.
- API base same origin `/api`. Use `UI.api(path, options)` → parsed JSON; throws `ApiError`.
- No frameworks, no build step, no external network assets/fonts. System font stacks only (UI sans + mono); no Google Fonts.
- Every page has loading skeleton, error state with Retry, empty state with explanation. No placeholder lorem ipsum or fake numbers.
- Currency `$0.00`, token formatting `169.9M`, `1.2B`, `950.3K`, full exact numbers via Intl in tooltips. Use tabular numerals.

## 6. Testing & acceptance

`npm test` runs `node --test tests/` and must pass. Tests must use temp dirs/env (`LARPCODE_DB`, temp data dir, port 0) and never touch real user ledger/source. Core acceptance checks:
1. On real source, ledger records sum tokens = message-level sum = 169,905,025 at the 21:51 snapshot (live sync may increase afterwards); no reliance on `session_v2` totals.
2. Re-running sync is idempotent (record count unchanged, totals unchanged).
3. Source missing/locked → API still serves ledger history + status warns.
4. All endpoints return contract shape; 404/400 errors obey shape.
5. Server binds only 127.0.0.1; path traversal rejected; no prompt/reasoning content present in API JSON or ledger (fixture test with canary strings).
6. UI: all 8 pages reachable, no console errors, all controls functional, desktop (1440×900) + narrow (1024×768) + mobile-ish (820×1180 window) usable.

## 7. Reporting format (every worker → orchestrator)

Use: `DONE / OUTPUT / VERIFIED / BLOCKED / NOTES FOR INTEGRATOR`. Report only real checks you ran. Keep the final message compact.

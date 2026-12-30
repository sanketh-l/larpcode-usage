# Backend module contract (analytics.js ↔ server.js)

Owner of `src/server/analytics.js`: analytics-eng. Owner of `src/server/server.js`: api-eng. Owner of `src/server/ledger.js`: ledger-eng. Full JSON shapes are in `CONTRACT.md` §4 — this file only fixes the function signatures so the two files can be written in parallel.

`analytics.js` is CommonJS, imports only Node built-ins (`node:sqlite` not required — it receives an open `DatabaseSync` handle as `db`). All functions are synchronous. Timestamps are ms epoch; day/week/month grouping uses server local timezone. Token object helper: `{ input, output, reasoning, cacheRead, cacheWrite, total }` (all integers, `total` = sum of five).

```js
// --- helpers (exported, unit-testable) ---
rangeBounds(range, now)  // 'all'|'30d'|'7d'|'today' -> { range, from: number|null, toExclusive: number|null }
                         // today: local 00:00 today .. local 00:00 tomorrow; 7d: local 00:00 of (today-6d) .. tomorrow 00:00; 30d: (today-29d) .. tomorrow; all: {null,null}
buildWindows(records, settings, now)
                         // records: array sorted by createdAt asc or any order -> array of 5-hour chained windows
                         // [{ id:'5h-<start>', start, end, tokens, requests, sessions:Set<string>|string[], rootSessions, active, models: Map|object, agents: Map|object }]
                         // window chaining: first record starts window at its createdAt; window covers [start, start+5h); next record with createdAt >= end starts new window
limitRows(db, settings, now)   // -> { session: LimitRow, week: LimitRow, day: LimitRow } per CONTRACT §4 LimitRow

// --- endpoint builders (return the exact JSON object for each endpoint) ---
getOverview(db, { range = 'all', now, settings })   // CONTRACT §4.2
getUsage(db, { period = '24h', now, settings })     // CONTRACT §4.3
getActivity(db, { now })                            // CONTRACT §4.4
getActivityDay(db, { date, now })                   // CONTRACT §4.5 (date = 'YYYY-MM-DD'; throws Error with .code='BAD_REQUEST' if invalid)
getSessions(db, { range = 'all', q = '', sort = 'recent', filter = 'all', project = 'all', now })  // CONTRACT §4.6
getSessionDetail(db, { id, now })                   // CONTRACT §4.7 object, or null when session id not in ledger
getModels(db, { range = 'all', now })               // CONTRACT §4.8
getTools(db, { range = 'all', now })                // CONTRACT §4.9
getRecords(db, { query = {}, now })                 // CONTRACT §4.10; query = raw string params object (range,date,page,pageSize,q,agent,project,model,finish,errors,session,sort,dir)
getExport(db, { type = 'records', query = {}, now })// CONTRACT §4.11; returns { filename, contentType, body } where body is the complete CSV or JSON string
```

Rules:
- Every analytics function reads only the ledger tables (`records`, `sessions`, `prompts`, `projects` if present) and must tolerate an empty ledger (zero rows) returning contract-shaped zero/empty values, never throwing.
- Session metadata joins use `LEFT JOIN sessions s ON s.id = r.session_id` and `COALESCE(s.title, r.session_title)`, `COALESCE(s.parent_id, r.session_parent_id)`, `COALESCE(s.project_id, r.project_id)`, `COALESCE(s.project_name, r.project_name)`, `COALESCE(s.project_path, r.project_path)` so history survives even if a session row were missing. `isSubagent` = resolved `parent_id != null`.
- `records.tool_calls` is JSON text ({name,status,category,skill?}[]); parse defensively (`[]` on invalid).
- Never select/return any prompt text, reasoning text, assistant text, tool input or tool output (those are not stored in the ledger anyway).
- Invalid enum values for `range`/`period`/`sort`/`filter`/`dir`/`format`/`type`: either clamp to default (server may validate first and return 400). Server validates query enums and returns 400 `{error:{code:'bad_request',...}}`; analytics stays tolerant.
- `Date` math must be DST-safe using local `new Date(y, m, d + delta, h, 0, 0, 0)` construction, never adding 86400000 ms for local days/weeks.
- Shares/percentages are fractions 0..1 unless the field name ends in `Pct` (then 0..100). `pct` in LimitRow is 0..100. Round nothing to integers except token counts; share floats can keep full precision (round to 6 decimals OK).
- Performance: ledger has ~2k–50k records. Prefer a handful of SQL aggregate queries or one pass over records in JS; avoid per-record SQL N+1. Total time for all endpoints on 10k records should stay under ~150 ms each.

---

## Sync architecture (2026-12-29 startup fix)

The analytics contract above is unchanged. This section records the startup/sync architecture that keeps the full ledger sync off the HTTP event loop and lets `/api/status` answer before the first sync finishes.

### Files, exports and contracts

- **`src/server/ledger.js`**
  - `syncLedgerFile({ ledgerPath, srcPath, syncAt, wallStart }) -> { failure }` (exported): worker-safe entry point. Opens the existing ledger file directly (no schema init, no journal-mode change, no settings access), runs the sync core, records failure metadata on its own connection, and closes the connection. Throws only when the ledger file itself cannot be opened/configured.
  - `fingerprintSource(srcPath) -> string` (exported): cheap stat-only fingerprint of the source DB and its `-wal` (`srcPath|dbSize:dbMtime|walSize:walMtime`, or `-` when no WAL); `''` when the source cannot be stat'ed. Never throws.
  - `runSyncCore(db, { srcPath, syncAt, wallStart }) -> { failure }` (internal helper, shared with `Ledger.prototype.syncNow()`): reads the source strictly read-only and upserts the ledger in one transaction; it captures the fingerprint before reading so any concurrent source write leaves the stored fingerprint stale.
  - `recordSyncFailureIn(db, srcPath, err, attemptAt)` (internal helper): writes `last_sync_error`, `last_sync_attempt_at` and `source_path` to `meta`; never throws.
  - Meta key `source_fingerprint`: written on a successful sync; read with `Ledger.prototype.getSourceFingerprint() -> string` (`''` when absent).
  - `Ledger.prototype.syncNow()` remains **synchronous** and returns `getStatus()`; `scripts/sync-once.js` and non-coordinator fallbacks still use it. It shares `runSyncCore` and records failures via `_recordSyncFailure`.
  - `Ledger.prototype.recordSyncFailure(srcPath, err, attemptAt)`: never-throwing public wrapper the coordinator uses to record worker crashes/failures on the main ledger connection.
- **`src/server/sync-worker.js`**: `node:worker_threads` worker entry point. Receives `{ type: 'sync', id, ledgerPath, srcPath, syncAt, delayMs? }` (`delayMs` is test-only; production passes 0) and replies `{ type: 'result', id, ok, crashed, error }`. It never reads settings, env or URLs and never logs.
- **`src/server/server.js`** (exports `createApp`, `startServer`, `createSyncCoordinator`)
  - `createSyncCoordinator({ ledger, nowMs, workerPath, delayMs = 0 }) -> { trigger, close, isSyncing, startedAt, kind, stats }`
    - `trigger({ kind = 'auto', force = false, srcPath } = {})` returns a promise that never rejects and resolves to `{ ok: true } | { ok: false, error, crashed } | { skipped: true } | { cancelled: true }`.
    - **Single-flight / coalescing:** requests for the in-flight source join it; a different source queues one forced follow-up; latest source path wins (superseded queued jobs settle with the newest queued outcome, and returning to the in-flight path cancels a pending different-path follow-up).
    - **Fingerprint skip:** with `force: false` (periodic), the coordinator skips the job when the last sync succeeded and stored `source_fingerprint` equals `fingerprintSource(resolvedSourcePath)`.
    - **Crash / respawn:** worker error, unexpected exit or message error fails pending jobs with `crashed: true`, records the failure on the main ledger via `ledger.recordSyncFailure`, and the next trigger spawns a fresh worker.
    - `stats` = `{ started, completed, failed, skipped, joined, crashed }`; `isSyncing()`, `startedAt()` and `kind()` describe the current in-flight job.
  - `startServer({ dataDir, port = 0, now, workerPath, syncDelayMs = 0, settingsSyncWaitMs = 3000 }) -> { url, port, close, ledger, server, sync }`
    - Listens on `127.0.0.1` **before** triggering the initial forced sync, so `/api/status` answers while the first sync runs. `startServer()` itself still resolves only after the initial sync commits.
    - `GET /api/status` gains additive `source.syncing` (boolean) and `source.syncStartedAt` (epoch ms or `null`). `signature` = `` `${ledger.records}:${source.lastSyncAt}:${source.lastEventAt}:${syncing ? 1 : 0}` ``.
    - `POST /api/sync` force-triggers a sync (bypasses the fingerprint skip; joins/coalesces with an in-flight job for the same source) and awaits it before returning `{ ok: true, status }`.
    - `PUT /api/settings` waits up to `settingsSyncWaitMs` (default 3000 ms) when `dataSourcePath` changes and a sync is triggered; if the sync is still running after the grace period, the response returns and the sync continues in the background.
    - `close()` ordering: stop the timer, await `coordinator.close()` (cancels pending jobs and terminates the worker), close the HTTP server (300 ms fallback to `closeAllConnections`), then await `app.close()` (closes the ledger).
- **`src/desktop/main.js`**: `READY_TIMEOUT_MS` raised from 30000 to 45000.

The source DB stays strictly read-only (`readOnly: true`, `busy_timeout = 5000`) in both the synchronous core and the worker.

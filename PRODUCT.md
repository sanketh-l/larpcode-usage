# Product

<!-- impeccable:product-schema 1 -->

## Platform

web (local-first desktop app: Electron shell around a 127.0.0.1-only Node server; Microsoft Edge app-mode fallback)

## Stack

delegated: zero-dependency Node 24 HTTP server using built-in `node:sqlite` for the durable ledger, vanilla ES-module frontend (no bundler), and an Electron shell installed as a dev dependency. Chosen for reliability on this machine, offline operation, fast startup, and no build pipeline risk.

## Users

A heavy LarpCode (OpenCode-based desktop coding agent) user on Windows who runs parallel agent swarms and wants a truthful, always-available record of local token usage. They open it from a Desktop shortcut the way they would open Claude Code's usage/stats screen.

## Product Purpose

Show how many tokens LarpCode has consumed, where they went, and when — with Claude Code-style plan-usage bars, a dot-matrix activity calendar (by day or hour), and a complete durable ledger of every local model response. Success means the user can answer "how much have I used, on what, in which session, and when did it happen" in seconds without touching LarpCode's database or relying on memory.

## Positioning

A durable, message-level usage ledger built specifically for LarpCode's local SQLite store. Unlike LarpCode's own session totals (which under-report), it counts every assistant response once, keeps history even if LarpCode deletes old sessions, and never stores prompts or reasoning text.

## Operating Context

Runs on the user's Windows PC. Reads LarpCode's local database at `%APPDATA%\ai.larpcode.desktop\xdg\data\opencode\opencode.db` strictly read-only, mirrors metadata into its own SQLite ledger under the app folder, and refreshes while open. Opened from `LarpCode Usage.lnk` on the Desktop. Data is local only; no telemetry, accounts, or network calls.

## Capabilities and Constraints

- Reads `session_message` (assistant + user timestamps), `session_v2`, and `project` tables; never reads or stores prompt/reasoning/tool-output text.
- Token buckets: input, output, reasoning, cache read, cache write; total = sum of the five. Recorded cost comes from LarpCode (`data.cost`), $0 for free models.
- 5-hour session windows start at the first response after the previous window ends. Weekly windows reset on a configurable weekday/hour. Daily budget is optional.
- LarpCode exposes no plan ceiling locally; limit bars use honest, user-configurable **Local budgets** with pace, burn rate and projection.
- Pages: Overview, Usage, Activity (daily + hourly dot matrices), Sessions (with subagent hierarchy + turn timeline), Models, Agents & Tools, Records (filterable, paginated, exportable), Settings.
- Exports: CSV and JSON for records, daily aggregates, and sessions.
- All history remains useful with sparse data (currently one active day); empty, missing-source, error, loading, and stale states are explicit.

## Brand Commitments

The user pinned the visual reference: Claude Code's usage/stats screen — warm paper card, deep ink type, signature clay-orange dot-matrix activity grid, rounded metric tiles, and a dark `/usage` terminal panel with periwinkle bars for limits. The app must feel like a first-class sibling of that screen, not a generic admin template. App name: **LarpCode Usage**.

## Evidence on Hand

Real local LarpCode database: 5 projects, 52 sessions (8 root, 44 subagent), 2,424 messages of which 2,029 are assistant responses; 2,005 carry token counts. At first snapshot: 169,905,025 total tokens (6,646,812 input · 1,354,887 output · 1,322,206 reasoning · 160,581,120 cache read · 0 cache write), 2029 assistant responses, 2005 with usage, model `deepseek-v4.1-flash-free`, recorded cost $0. Session totals in `session_v2` are stale/incomplete (39.7M) and must not be used as the usage source of truth. No screenshots of the app exist yet.

## Product Principles

1. **Message-level truth.** Every assistant response counts once; sums are reproducible from the ledger.
2. **Local and private by default.** Loopback only; no prompt text, reasoning text, or tool output is copied into the ledger.
3. **Claude Code familiarity, LarpCode facts.** Keep the usage-screen reading order and signature dot grid; every label, unit, and attribution row tells the truth about LarpCode.
4. **Dense but calm.** One glance answers the headline; every chart and row is inspectable and exports cleanly.
5. **Never lose history.** The ledger outlives source sessions and keeps serving the last good snapshot if LarpCode is closed or its DB is locked.

## Accessibility & Inclusion

WCAG AA text contrast, full keyboard operation with a visible focus ring, semantic landmarks and table headers, focus-trapped drawers/settings, `prefers-reduced-motion` respected, tooltips reachable by focus as well as hover, no color-only encoding (values and labels accompany heat levels).

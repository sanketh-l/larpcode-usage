# LarpCode Usage — Windows Installer

## What the installer is

- **Artifact:** `dist\LarpCode-Usage-Setup-1.0.0.exe`
- **Format:** NSIS assisted installer, **Windows 10/11 x64**, **per-user** (no administrator rights required).
- **Unsigned:** there is no code-signing certificate. Windows SmartScreen may warn on first launch (see below).
- **Interactive options:** the user can choose the install folder; the installer creates **Desktop** and **Start Menu** shortcuts named **LarpCode Usage**. The default per-user location is `%LOCALAPPDATA%\Programs\LarpCode Usage`.
- **What gets installed:** `LarpCode Usage.exe` (Electron 45.8.2 runtime), `Uninstall LarpCode Usage.exe`, and the app files under `resources\app\` (`src\`, `public\`, `scripts\sync-once.js`, `package.json`). The app is packaged with `asar: false`, so every file is a normal filesystem file and the API server child process runs directly from `resources\app\src\server\server.js` via `ELECTRON_RUN_AS_NODE=1`.
- **No runtime npm dependencies** are bundled or needed on the target machine.
- **Identity:** appId `com.larpcode.usage`, product name `LarpCode Usage`, version `1.0.0`.

## Installing

1. Double-click `dist\LarpCode-Usage-Setup-1.0.0.exe`.
2. If Windows SmartScreen shows **"Windows protected your PC"**, click **More info**, then **Run anyway**. The build is unsigned, so this prompt is expected.
3. Keep the default install folder or choose another one, then finish the wizard. The app can be started from the Desktop shortcut, the Start Menu shortcut, or the installed `LarpCode Usage.exe`.
4. On first launch, the app picks a free loopback port in `4319–4339` (preferring `4319`; if all of those are taken it falls back to an OS-assigned port), starts its local API server, auto-detects LarpCode's database, and syncs the new ledger.

Silent install (for scripted testing):

```powershell
Start-Process -FilePath .\dist\LarpCode-Usage-Setup-1.0.0.exe -ArgumentList '/S', '/D=C:\Some\Folder\LarpCodeUsage' -Wait
```

`/D=` must be the **last** argument, must not be quoted, and the path must not contain spaces.

## Uninstalling

- Open **Settings → Apps → Installed apps → LarpCode Usage → Uninstall**, or run `Uninstall LarpCode Usage.exe` from the install folder.
- Silent uninstall:

```powershell
Start-Process -FilePath 'C:\Some\Folder\LarpCodeUsage\Uninstall LarpCode Usage.exe' -ArgumentList '/currentuser', '/S' -Wait
```

The installer removes the app files, the uninstall registry entry, and the Desktop and Start Menu shortcuts. **User data in `%APPDATA%\LarpCode Usage\data` is intentionally kept** (`deleteAppDataOnUninstall: false`) so reinstalling or upgrading preserves the ledger and settings.

## Where data lives

| Item | Path |
| --- | --- |
| Ledger | `%APPDATA%\LarpCode Usage\data\ledger.sqlite` (plus `-wal` / `-shm` while open) |
| Settings | `%APPDATA%\LarpCode Usage\data\settings.json` |
| Chromium/Electron cache | `%APPDATA%\LarpCode Usage\` (same folder as dev Electron runs) |

- The packaged app always passes `LARPCODE_USAGE_DATA_DIR = path.join(app.getPath('userData'), 'data')` to its server child process, so data is writable and outside the install folder.
- Development runs are unchanged: without `LARPCODE_USAGE_DATA_DIR`, the server uses `<repo>\data`.
- Upgrading/reinstalling over an existing installation keeps the existing ledger and settings.
- Installing replaces any existing Desktop or Start Menu shortcut with the same name (`LarpCode Usage`).

## On a PC without LarpCode installed

- The source auto-detection checks `%APPDATA%\ai.larpcode.desktop\xdg\data\opencode\opencode.db` first, then other `opencode\opencode.db` locations (`XDG_DATA_HOME`, `%APPDATA%\opencode`, `%LOCALAPPDATA%\opencode`, `~/.local/share`).
- If none exists, the dashboard shows the **source offline** state (`source.exists=false`, `source.readable=false`, with the error in `/api/status`), and the ledger stays empty (or keeps any history already synced) until a valid database path is set in **Settings** (`dataSourcePath`) or via the `LARPCODE_DB` environment variable.
- The app itself still starts and serves its UI normally; only the source sync is unavailable.

## Rebuilding the installer

Prerequisites: Windows x64, Node.js 24+ / npm, and network access on the first build (electron-builder downloads the Electron zip and NSIS tools into `%LOCALAPPDATA%\electron-builder\Cache`).

One-command rebuild from the repo root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-installer.ps1
```

What the script does:

1. Runs `npm install --no-audit --no-fund` only if `electron-builder` / Electron binaries are missing (`-ForceDependencyInstall` forces it).
2. Sets `CSC_IDENTITY_AUTO_DISCOVERY=false` and runs `npm run build:installer` (`electron-builder --win nsis --x64`).
3. Fails loudly if `dist\LarpCode-Usage-Setup-<version>.exe` is missing; otherwise prints the artifact path, size, SHA256, and build duration.

The direct npm equivalent is `npm run build:installer`. The electron-builder configuration lives in the `build` block of `package.json`.

## Current build

| Field | Value |
| --- | --- |
| Artifact | `<repo>\dist\LarpCode-Usage-Setup-1.0.0.exe` (also attached to the GitHub Release `v1.0.0`) |
| Size | 121,997,250 bytes (116.35 MB) |
| SHA256 | `868ace508b20e8dd5ea2fbd0537ab479644c35c14389f72afa8eb91903a0b9d0` |
| Built | 2026-12-29 23:47:42 IST, build duration 97.0 s script-reported (99.5 s wall) |
| Output folder | `dist\` (includes `win-unpacked\`, blockmap, `builder-debug.yml`) |

This is the **startup/sync fix build** (2026-12-29): it keeps the completed "The Vermilion Almanac" redesign (all 8
pages, cooled chalk paper, bundled fonts, same UI/design apart from the new syncing states) and fixes the startup
timeout. `startServer()` previously ran the full synchronous ledger sync before `server.listen()`, so Electron's
`/api/status` readiness probe timed out after 30 s. The server now listens first; initial, periodic, manual and
settings-path syncs run in a `node:worker_threads` worker (`src\server\sync-worker.js`), `/api/status` adds
`source.syncing` / `source.syncStartedAt`, and the shell shows syncing labels while the first import runs. `package.json`
declares `"author": "LarpCode"`, so the installer and app executable carry `CompanyName=LarpCode`. The SHA256 is
specific to this artifact snapshot; it changes whenever any packaged file under `public\**`, `src\**` or
`package.json` changes.

## Startup/sync fix build verification evidence (2026-12-29)

All checks below were run against the current startup/sync fix artifact on this Windows 11 x64 machine. The app was
left running at the end of verification (main PID 3048, server child PID 22020 on `127.0.0.1:4319`).

| Check | Result |
| --- | --- |
| Build | `scripts\build-installer.ps1` exit 0, empty stderr; `dist\LarpCode-Usage-Setup-1.0.0.exe` 121,997,250 bytes, SHA256 `868ace508b20e8dd5ea2fbd0537ab479644c35c14389f72afa8eb91903a0b9d0`, mtime 2026-12-29 23:47:42 IST; 97.0 s script-reported (99.5 s wall) |
| Packaged contents | `win-unpacked\resources\app` has 43 files; top-level only `package.json`, `public\`, `scripts\`, `src\`; no `node_modules`, `tests`, `data`, `*.db` or `app.asar`; `src\server\sync-worker.js` included (1,255 B); 10/10 source/runtime files byte-identical to repo (incl. `src\server\server.js` 38,698 B); packaged `package.json` 284 B (electron-builder prunes scripts/devDependencies/build from the 1,716 B repo file — expected); `win-unpacked\LarpCode Usage.exe` 250,922,496 B, ProductName `LarpCode Usage`, FileVersion `1.0.0` |
| Test suite | `npm test` (`node --test "tests/*.test.js"`): **7 test files, 116 tests — 116 pass, 0 fail, 0 cancelled, 0 skipped** (17 suites, ~12.8 s; was 6 files / 105 tests). Per file: analytics 34, api 15, ledger 24, security 9, frontend 15 (+2), desktop 10, startup-sync 9 (new `tests/startup-sync.test.js`). `tests/desktop.test.js` also `node --check`s `src\server\sync-worker.js`; shortcut read-back accepts exactly the dev launcher (`wscript.exe` + `<repo>\scripts\launch.vbs` + `<repo>\public\assets\icon.ico`, workdir repo root) OR the installed app (`%LOCALAPPDATA%\Programs\LarpCode Usage\LarpCode Usage.exe`, empty args or `<exe>,0` or installed `icon.ico`, workdir exe folder, exe must exist); missing/wrong shortcut fails |
| Reviews | Final gate on the integrated deliverable: specialist correctness reviewer **PASS 9/10**, reverse reviewer **PASS 9/10** after round 2. Round-1 FAILs (queued follow-up promise cycle for A→B→C; queued B not cancelled on A→B→A; weak shortcut test) were fixed and covered by `tests/startup-sync.test.js` tests 8 and 9 (9 tests total) plus the tightened shortcut test |
| Packaged smoke (`dist\win-unpacked`, isolated `--user-data-dir`, real read-only source DB 1,536,319,488 B, 2026-12-29 23:50:10–23:50:40) | **23/23 PASS**. Cold fresh isolated data: listener 5,830 ms; first `/api/status` 200 at 6,070 ms with `syncing:true`, `readable:false`, `records:0`, `syncStartedAt` present; window title `Overview · LarpCode Usage` at 7,171 ms; first sync completed at 14,633 ms (`lastSyncDurationMs` 9,367), records 13,819, sessions 305, prompts 645; 16 status samples max latency 219.4 ms; `/api/overview` during sync 56.8 ms; graceful close, port freed. Warm relaunch on fresh data: listener 5,597 ms, status 5,634 ms, title 6,665 ms; closed cleanly while sync was still running. Real user data dir and settings hash untouched. Note: the very first execution of this freshly built unsigned exe (23:48:42) took 23.5 s to listen (cold AV scan); every later launch took 4.5–5.8 s |
| Silent install | `LarpCode-Usage-Setup-1.0.0.exe /currentuser /S` exit 0 in 39.0 s; installed `%LOCALAPPDATA%\Programs\LarpCode Usage\` (`LarpCode Usage.exe` 250,922,496 B, 2026-12-29 23:47:34, ProductName `LarpCode Usage`, FileVersion `1.0.0`) |
| Installed file match + shortcuts | Installed `resources\app` files SHA256-match the repo (`server.js` 38,698; `ledger.js` 33,732; `sync-worker.js` 1,255; `main.js` 13,422; `core.js` 55,007; `pages\settings.js` 36,962; `pages\overview.js` 46,306; `scripts\sync-once.js` 1,009); packaged `package.json` 284 B pruned. Desktop `LarpCode Usage.lnk` and Start Menu `LarpCode Usage.lnk` both target the installed exe, empty args, icon `<exe>,0`, workdir install dir. Uninstall entry `HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\350e8550-3af9-5fb7-be31-f73bf37ce6fe`: DisplayName `LarpCode Usage`, DisplayVersion `1.0.0`, Publisher `LarpCode`. The pre-existing desktop shortcut was not restored to the dev launcher this time — the installed app shortcut is the legitimate state |
| Installed launch #1 (cold, real data `%APPDATA%\LarpCode Usage\data`, real live source) | Listener 26,129 ms; first `/api/status` at 26,617 ms (`syncing:true`, `readable:true`, records 11,812 — pre-existing ledger kept); title `Overview · LarpCode Usage` at 28,858 ms; sync done at 38,092 ms: `syncing:false`, `readable:true`, records **13,861**, `source.recordCount` 13,824, sessions 317, prompts 694, `lastSyncDurationMs` 11,750, `lastSyncError` null; 27 status samples max 1,341 ms; `/api/overview` during sync 814 ms. Real `ledger.sqlite` grew 6,668,288 → 7,827,456 B; `settings.json` (225 B, mtime 2026-12-28 18:06:13) SHA256 unchanged (`3DC460A38081…`); `CloseMainWindow()` True, 0 processes, port freed |
| Installed launch #2 (warm, real data) | Listener 4,484 ms; first status 4,785 ms (`syncing:true`, `readable:true`, records 13,861); title 7,099 ms; sync done at 17,682 ms: records 13,864, `source.recordCount` 13,827, `lastSyncDurationMs` 12,997, no error; 27 status samples max 1,703.9 ms; `/api/overview` during sync 863.4 ms |
| Served UI from installed app | `GET /js/core.js` 200, 54,940 chars, contains `Importing LarpCode DB`, `Syncing first time` and the 2 s fast-poll clamp; `GET /` 200 with `<title>LarpCode Usage</title>`; `GET /api/status` 200 in 146 ms |
| Source DB read-only | Source DB 1,536,319,488 B (+74.7 MB WAL), opened strictly read-only; app left running: main PID 3048 (~95 MB), server child PID 22020 (~221 MB) listening on `127.0.0.1:4319` |

## Verification evidence (2026-12-28, previous pre-startup-fix build — historical)

All checks below were run against the built installer on this Windows 11 x64 machine. The **Previous build smoke test**
rows were run against the 2026-12-28 artifact (`e02ff4a2...8bdc462`, 121,992,642 bytes; 42/42 checks passed,
2026-12-28 14:13–14:14 IST), before the 2026-12-29 startup/sync fix; they are kept as historical evidence. The
**Earlier snapshot checks** rows were verified on the first build of the same app code (since then only UI files,
`sessions.js` and `author` changed) — re-run them if you rebuild.

### Previous build smoke test (2026-12-28, pre-startup-fix — historical)

| Check | Result |
| --- | --- |
| Build via `scripts\build-installer.ps1` | Passed; artifact exists; 121,992,642 bytes; SHA256 `e02ff4a2...8bdc462`; 80.7 s |
| Installer + installed exe metadata | `ProductName=LarpCode Usage`, `CompanyName=LarpCode`, `FileVersion=1.0.0`, `LegalCopyright=Copyright (c) 2026 LarpCode` |
| Silent install `/currentuser /S` (default per-user dir) | Exit 0 in 17.3 s; `%LOCALAPPDATA%\Programs\LarpCode Usage\` created with `LarpCode Usage.exe`, `Uninstall LarpCode Usage.exe`, `resources\app\` |
| Packaged content = final code | `resources\app\` has `src\desktop\main.js`, `src\server\{server,ledger,analytics}.js`, `public\`, `scripts\sync-once.js`, `package.json` (no `tests`/`data`/`docs`/`node_modules`); sizes: `sessions.js` 58,600 B, `records.js` 55,792 B, `usage.js` 45,381 B, `settings.js` 36,562 B, `charts.js` 44,032 B, `base.css` 38,973 B, `charts.css` 23,733 B, `settings.css` 19,951 B, `sessions.css` 43,179 B, `records.css` 31,755 B, `usage.css` 32,099 B; `sessions.js` `.se-rowopen` has no `aria-haspopup` |
| Installed shortcuts + registry | Desktop + Start Menu `LarpCode Usage.lnk` created, both target `<install>\LarpCode Usage.exe`; uninstall entry `HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\350e8550-3af9-5fb7-be31-f73bf37ce6fe` with `DisplayName=LarpCode Usage`, `DisplayVersion=1.0.0`, `Publisher=LarpCode` |
| Launch + startup | Window title `Overview · LarpCode Usage`; server child listening on `127.0.0.1:4319`; `/api/status` reachable ~22.7 s after launch |
| `/api/status` | `ok:true`; ledger records `7,220`, sessions `161`, prompts `270`, `source.exists=true` (live source synced into the packaged ledger) |
| Packaged UI served | `GET /` 200 with `<title>LarpCode Usage</title>`, `theme-color`, preloads `fraunces-latin.woff2` / `instrument-sans-latin.woff2` / `jetbrains-mono-latin.woff2`; `/styles/tokens.css` contains `--paper:#EDEEE9`; served `sessions.js` = 58,600 bytes with `.se-rowopen` carrying `aria-label` only; served `settings.css` = 19,951 bytes; bundled `fraunces-latin.woff2` 200 (36,472 bytes); `/api/settings` returns only non-secret keys (`dataSourcePath`, `budgets`, `weeklyResetDay`, `weeklyResetHour`, `theme`, `refreshSeconds`, `resolvedSourcePath`, `autoDetectedPath`, `ledgerPath`) |
| Data dir `%APPDATA%\LarpCode Usage\data` | Pre-existing `ledger.sqlite` + `-wal`/`-shm` (updated during launch) and `settings.json` present; `settings.json` SHA256 unchanged after the run |
| Close via `CloseMainWindow()` | `True`; all 5 installed-app processes exited and port freed; no orphan server child |
| Silent uninstall `/currentuser /S` | Install dir removed in 8.8 s; Desktop + Start Menu shortcuts removed; uninstall registry key removed |
| Data kept on uninstall | `%APPDATA%\LarpCode Usage\data` still has `ledger.sqlite`, `ledger.sqlite-wal/-shm`, `settings.json` |
| Cleanup | Desktop dev shortcut restored from backup (`wscript.exe` → `scripts\launch.vbs`) and the dev app relaunched on 4319 with `ok:true`; no listeners 4319–4339 left by the installed app; `npm test` 105 / 105 |

### Earlier snapshot checks (historical, same app code family; verified on the first build)

| Check | Result |
| --- | --- |
| Packaged contents (`resources\app\`) | `src\desktop\main.js`, `src\server\{server,ledger,analytics}.js`, `public\**`, `scripts\sync-once.js`, `package.json`; no tests/data/docs/node_modules |
| Silent install to custom folder `/S /D=...\lcu-installer-test\LarpCodeUsage` | Exit 0 in 28.7 s; `LarpCode Usage.exe`, `Uninstall LarpCode Usage.exe`, `resources\app\` present |
| Installed shortcuts | Desktop and Start Menu `LarpCode Usage.lnk` both target `<install>\LarpCode Usage.exe` |
| `/api/status` (earlier snapshot) | `ok:true`; source readable `true`; live source DB auto-detected; ledger records `3922`, sessions `132`, prompts `204` |
| SQLite count vs API | Direct SQLite read `3922` equals `/api/status` ledger records `3922`; post-close read matches pre-close |
| `GET /api/overview?range=all` | `tokens.total = 320,961,637` (> 200,000,000); messages `3922`, sessions `131` |
| Single-instance | Second launch exited with code 0; process tree (5), server child (1), and listener (1) unchanged; original window still alive |
| `npm test` | 105 / 105 pass |

Notes from the historical 2026-12-28 smoke runs:

- electron-builder stores the per-user uninstall entry under a GUID key (`HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\350e8550-3af9-5fb7-be31-f73bf37ce6fe` for appId `com.larpcode.usage`) with `DisplayName=LarpCode Usage`, so Windows Settings → Apps lists it as **LarpCode Usage**.
- The existing dev-mode Desktop shortcut (`wscript.exe` → `scripts\launch.vbs`) was backed up before installing and restored after uninstalling, because the installer intentionally overwrites a shortcut with the same name. The existing Start Menu `LarpCode` folder was untouched.
- The pre-existing dev Electron preview (holding port 4319 and the `%APPDATA%\LarpCode Usage` single-instance lock) was closed gracefully with `CloseMainWindow()` before the installed-app launch test, then relaunched via the restored shortcut.
- `CloseMainWindow()` exits the app in ~2–4 s. The data directory keeps SQLite WAL/SHM files while the app is open; that is normal and expected.

## Known limitations

- **Unsigned build:** SmartScreen warning until the project is code-signed; no auto-updater is configured.
- **Windows x64 only:** the electron-builder target is `nsis` + `x64`.
- **Rebuilds change the hash:** rebuild with `scripts\build-installer.ps1` after any change under `public\**`, `src\**` or `package.json`, and update the size/SHA256 above.
- **First launch of an unsigned build:** the very first execution of a freshly built unsigned exe can take ~20–25 s to start listening while AV scans it; later warm launches take ~4.5–7 s. The desktop readiness timeout is 45 s (`READY_TIMEOUT_MS = 45000`).
- **No per-machine install:** the installer is per-user (`perMachine: false`); installing for all users is not supported by this configuration.

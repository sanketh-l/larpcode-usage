'use strict';

/**
 * Lane F — Desktop / launcher static integrity tests.
 *
 * Pure static/Node checks plus read-only PowerShell parser/shortcut checks.
 * No server spawns, no browser, no network, no real data directories.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const POWERSHELL = process.platform === 'win32' ? 'powershell.exe' : 'pwsh';

function abs(rel) {
  return path.join(ROOT, rel);
}

function read(rel) {
  return fs.readFileSync(abs(rel), 'utf8');
}

function relOf(file) {
  return path.relative(ROOT, file).replace(/\\/g, '/');
}

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function runPowerShell(script, timeout = 20000) {
  return spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    timeout,
    windowsHide: true,
  });
}

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* 1. Syntax                                                                  */
/* -------------------------------------------------------------------------- */

test('syntax: desktop, scripts, and server JS files pass node --check', () => {
  const files = [
    'src/desktop/main.js',
    'scripts/start.js',
    'scripts/sync-once.js',
    'src/server/server.js',
    'src/server/ledger.js',
    'src/server/sync-worker.js',
    'src/server/analytics.js',
  ];
  for (const rel of files) {
    assert.ok(fs.existsSync(abs(rel)), `${rel} must exist`);
    const result = spawnSync(process.execPath, ['--check', abs(rel)], {
      encoding: 'utf8',
      timeout: 10000,
      windowsHide: true,
    });
    assert.equal(
      result.status,
      0,
      `${rel} fails node --check:\n${result.stderr || result.stdout || (result.error && result.error.message) || ''}`
    );
  }
});

/* -------------------------------------------------------------------------- */
/* 2. PowerShell install script parses                                        */
/* -------------------------------------------------------------------------- */

test('scripts/install.ps1 parses cleanly with the PowerShell language parser', () => {
  assert.ok(fs.existsSync(abs('scripts/install.ps1')), 'scripts/install.ps1 must exist');
  const psPath = abs('scripts/install.ps1');
  const command = [
    '$errors = $null',
    '$tokens = $null',
    `[void][System.Management.Automation.Language.Parser]::ParseFile(${psQuote(psPath)}, [ref]$tokens, [ref]$errors)`,
    'if ($errors -and $errors.Count -gt 0) {',
    '  $errors | ForEach-Object { Write-Output ("PARSE_ERROR: " + $_.Message + " @ line " + $_.Extent.StartLineNumber) }',
    '  exit 2',
    '} else {',
    '  Write-Output "PARSE_OK"',
    '}',
  ].join('; ');

  const result = runPowerShell(command);
  assert.ok(!result.error, `could not launch ${POWERSHELL}: ${result.error && result.error.message}`);
  assert.equal(
    result.status,
    0,
    `PowerShell parser rejected scripts/install.ps1 (exit ${result.status}):\n${result.stdout || ''}${result.stderr || ''}`
  );
  assert.match(result.stdout || '', /PARSE_OK/);
});

/* -------------------------------------------------------------------------- */
/* 3. launch.vbs                                                              */
/* -------------------------------------------------------------------------- */

test('scripts/launch.vbs exists, has balanced quotes, relative root resolution, and WScript/Electron/Edge hints', () => {
  const file = abs('scripts/launch.vbs');
  assert.ok(fs.existsSync(file), 'scripts/launch.vbs must exist');
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(src.trim().length > 0, 'scripts/launch.vbs must not be empty');

  // Every non-comment physical line must have an even number of double quotes.
  const oddQuoteLines = [];
  src.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (trimmed.startsWith("'") || /^rem(?:\s|$)/i.test(trimmed)) return;
    const quoteCount = (line.match(/"/g) || []).length;
    if (quoteCount % 2 !== 0) oddQuoteLines.push(`line ${index + 1}: ${trimmed}`);
  });
  assert.deepEqual(oddQuoteLines, [], `launch.vbs has unbalanced double quotes:\n${oddQuoteLines.join('\n')}`);

  // Host + preferred Electron path + Edge app-mode fallback hints.
  assert.match(src, /wscript/i, 'launch.vbs should identify WScript as its host');
  assert.match(src, /electron/i, 'launch.vbs should prefer Electron when installed');
  assert.match(src, /msedge/i, 'launch.vbs should look for Microsoft Edge as a fallback');
  assert.match(src, /--app=/, 'launch.vbs should launch the Edge fallback in app mode');
  assert.match(src, /src\\server\\server\.js/i, 'launch.vbs should reference the server entry relative to the project root');

  // Root must be derived from the .vbs location, not hardcoded to this machine.
  assert.match(src, /WScript\.ScriptFullName/i, 'launch.vbs should resolve its own path via WScript.ScriptFullName');
  assert.match(src, /GetParentFolderName\s*\(\s*scriptDir\s*\)/i, 'launch.vbs should derive the project root as the parent of scripts/');
  assert.ok(
    !src.toLowerCase().includes(ROOT.toLowerCase()),
    `launch.vbs must not hardcode the absolute project root (${ROOT})`
  );
  assert.doesNotMatch(
    src,
    /[A-Za-z]:\\Users\\[^\\\r\n"']+\\LarpCodeUsage/i,
    'launch.vbs must not hardcode a machine-specific C:\\Users\\...\\LarpCodeUsage path'
  );
});

/* -------------------------------------------------------------------------- */
/* 4. package.json                                                            */
/* -------------------------------------------------------------------------- */

test('package.json: Electron main entry, required scripts, version 1.0.0, Node >=24, electron devDependency', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.main, 'src/desktop/main.js');
  assert.equal(pkg.version, '1.0.0');

  for (const name of ['start', 'server', 'desktop', 'test', 'sync']) {
    assert.ok(pkg.scripts && typeof pkg.scripts[name] === 'string' && pkg.scripts[name].trim().length > 0,
      `package.json scripts.${name} must be present and non-empty`);
  }
  assert.equal(pkg.engines && pkg.engines.node, '>=24');
  assert.ok(
    pkg.devDependencies && typeof pkg.devDependencies.electron === 'string' && pkg.devDependencies.electron.length > 0,
    'package.json devDependencies.electron must be present'
  );
});

/* -------------------------------------------------------------------------- */
/* 5. Desktop shortcut read-back                                              */
/* -------------------------------------------------------------------------- */

// Normalize a Windows path for case-insensitive, separator-insensitive comparison.
// Relative paths resolve against cwd; trailing separators are ignored.
function normWinPath(value) {
  return path.resolve(String(value).trim()).replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}

// Parse a WScript.Shell IconLocation value: `path`,0 | "path with spaces",0 | path | path,0.
// Returns { file, index } (index null when omitted) or null when malformed.
function parseIconLocation(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const quoted = s.match(/^"([^"]+)"(?:,\s*(-?\d+))?$/);
  if (quoted) {
    return { file: quoted[1].trim(), index: quoted[2] === undefined ? null : Number(quoted[2]) };
  }
  const unquoted = s.match(/^([^"]+?)(?:,\s*(-?\d+))?$/);
  if (unquoted) {
    return { file: unquoted[1].trim(), index: unquoted[2] === undefined ? null : Number(unquoted[2]) };
  }
  return null;
}

// Tokenize shortcut arguments with simple Windows quoting rules.
// Returns [] for empty input, null for malformed/unbalanced quoting.
function parseShortcutArgs(raw) {
  const s = String(raw || '').trim();
  if (!s) return [];
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    if (/\s/.test(s[i])) { i += 1; continue; }
    if (s[i] === '"') {
      const close = s.indexOf('"', i + 1);
      if (close < 0) return null;
      tokens.push(s.slice(i + 1, close));
      i = close + 1;
      if (i < s.length && !/\s/.test(s[i])) return null;
    } else {
      let j = i;
      while (j < s.length && !/\s/.test(s[j])) {
        if (s[j] === '"') return null;
        j += 1;
      }
      tokens.push(s.slice(i, j));
      i = j;
    }
  }
  return tokens;
}

// Local-machine check: only meaningful where a "LarpCode Usage" desktop shortcut exists
// (e.g. after scripts\install.ps1 or the Windows installer). Other machines skip it.
test('Desktop shortcut read-back (when present): points at this repo\'s dev launcher (System32 wscript.exe + repo launch.vbs + repo icon.ico) or the installed app (%LOCALAPPDATA%\\Programs\\LarpCode Usage\\LarpCode Usage.exe)', (t) => {
  const shortcutPath = path.join(os.homedir(), 'OneDrive', 'Desktop', 'LarpCode Usage.lnk');
  if (!fs.existsSync(shortcutPath)) {
    t.skip(`no "LarpCode Usage" desktop shortcut on this machine (${shortcutPath})`);
    return;
  }

  const command = [
    '$ws = New-Object -ComObject WScript.Shell',
    `$s = $ws.CreateShortcut(${psQuote(shortcutPath)})`,
    '[pscustomobject]@{ target = $s.TargetPath; arguments = $s.Arguments; icon = $s.IconLocation; workingDirectory = $s.WorkingDirectory } | ConvertTo-Json -Compress',
  ].join('; ');

  const result = runPowerShell(command);
  assert.ok(!result.error, `could not launch ${POWERSHELL}: ${result.error && result.error.message}`);
  assert.equal(result.status, 0, `shortcut read-back failed:\n${result.stderr || ''}${result.stdout || ''}`);

  let info;
  try {
    info = JSON.parse((result.stdout || '').replace(/^\uFEFF/, '').trim());
  } catch (err) {
    assert.fail(`shortcut read-back did not return JSON: ${err.message}\nstdout: ${result.stdout}`);
  }

  // Exactly two legitimate shortcut states are accepted; anything else fails:
  //   (a) dev launcher: System32\wscript.exe running this repo's scripts\launch.vbs (the single
  //       documented argument; launch.vbs takes no parameters), icon from this repo's
  //       public\assets\icon.ico (optional ,0), working directory = this repo root.
  //   (b) installed app: the per-user NSIS install %LOCALAPPDATA%\Programs\LarpCode Usage\LarpCode
  //       Usage.exe (must exist on disk), no arguments, icon = <exe>,0 or an existing
  //       resources\app\public\assets\icon.ico inside that install, working directory = exe folder.
  const target = String(info.target || '').trim();
  const argsRaw = String(info.arguments || '').trim();
  const iconRaw = String(info.icon || '').trim();
  const workDir = String(info.workingDirectory || '').trim();

  const expectedWscript = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');
  const expectedLauncher = path.join(ROOT, 'scripts', 'launch.vbs');
  const expectedDevIcon = path.join(ROOT, 'public', 'assets', 'icon.ico');
  const expectedInstallExe = path.join(
    process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
    'Programs',
    'LarpCode Usage',
    'LarpCode Usage.exe'
  );

  const parsedIcon = parseIconLocation(iconRaw);
  assert.ok(
    parsedIcon,
    `shortcut icon location is malformed (got: ${iconRaw}); expected a path with optional ,index`
  );

  if (normWinPath(target) === normWinPath(expectedWscript)) {
    // (a) Dev launcher.
    const tokens = parseShortcutArgs(argsRaw);
    assert.ok(
      tokens,
      `dev-launcher shortcut arguments have malformed quoting (got: ${argsRaw}); expected "${expectedLauncher}"`
    );
    assert.equal(
      tokens.length,
      1,
      `dev-launcher shortcut arguments must be only this repo's launch.vbs "${expectedLauncher}" (got: ${argsRaw})`
    );
    assert.equal(
      normWinPath(tokens[0]),
      normWinPath(expectedLauncher),
      `dev-launcher shortcut arguments must point at this repo's launcher "${expectedLauncher}" (got: ${argsRaw})`
    );
    assert.equal(
      normWinPath(parsedIcon.file),
      normWinPath(expectedDevIcon),
      `dev-launcher shortcut icon must resolve to this repo's "${expectedDevIcon}" (got: ${iconRaw})`
    );
    assert.ok(
      parsedIcon.index === null || parsedIcon.index === 0,
      `dev-launcher shortcut icon index must be 0 or omitted (got: ${iconRaw})`
    );
    assert.ok(workDir, 'dev-launcher shortcut working directory is empty');
    assert.equal(
      normWinPath(workDir),
      normWinPath(ROOT),
      `dev-launcher shortcut working directory must be this repo root "${ROOT}" (got: ${workDir})`
    );
    return;
  }

  if (normWinPath(target) === normWinPath(expectedInstallExe)) {
    // (b) Installed app (per-user NSIS install).
    assert.ok(
      fs.existsSync(expectedInstallExe),
      `installed-app shortcut target does not exist on disk: ${expectedInstallExe}`
    );
    assert.equal(
      argsRaw,
      '',
      `installed-app shortcut must have empty arguments (got: ${argsRaw})`
    );
    const expectedInstallIcon = path.join(path.dirname(expectedInstallExe), 'resources', 'app', 'public', 'assets', 'icon.ico');
    const iconIsExeZero = normWinPath(parsedIcon.file) === normWinPath(expectedInstallExe) && parsedIcon.index === 0;
    const iconIsBundled = normWinPath(parsedIcon.file) === normWinPath(expectedInstallIcon)
      && (parsedIcon.index === null || parsedIcon.index === 0)
      && fs.existsSync(expectedInstallIcon);
    assert.ok(
      iconIsExeZero || iconIsBundled,
      `installed-app shortcut icon must be "<target>,0" or the install's "${expectedInstallIcon}" (got: ${iconRaw})`
    );
    assert.ok(workDir, 'installed-app shortcut working directory is empty');
    assert.equal(
      normWinPath(workDir),
      normWinPath(path.dirname(expectedInstallExe)),
      `installed-app shortcut working directory must be the exe folder "${path.dirname(expectedInstallExe)}" (got: ${workDir})`
    );
    return;
  }

  assert.fail(
    `shortcut target must be either the dev launcher "${expectedWscript}" or the installed app "${expectedInstallExe}" (got: ${target})`
  );
});

/* -------------------------------------------------------------------------- */
/* 6. Static desktop/launcher presence                                        */
/* -------------------------------------------------------------------------- */

test('src/desktop/main.js: ELECTRON_RUN_AS_NODE, port range 4319-4339, single-instance lock, icon.ico', () => {
  const main = read('src/desktop/main.js');
  assert.match(main, /ELECTRON_RUN_AS_NODE/, 'Electron main must set ELECTRON_RUN_AS_NODE for its server child');
  assert.match(main, /\bPREFERRED_PORT\s*=\s*4319\b/, 'Electron main must prefer port 4319');
  assert.match(main, /\bPORT_RANGE_END\s*=\s*4339\b/, 'Electron main port range must end at 4339');
  assert.match(
    main,
    /for\s*\(\s*(?:let|var)\s+\w+\s*=\s*PREFERRED_PORT\s*;\s*\w+\s*<=\s*PORT_RANGE_END\s*;\s*\w+\s*\+=\s*1\s*\)/,
    'Electron main must probe the 4319-4339 range'
  );
  assert.match(main, /requestSingleInstanceLock\s*\(/, 'Electron main must use app.requestSingleInstanceLock()');
  assert.match(main, /icon\.ico/, 'Electron main must reference icon.ico');
  assert.ok(fs.existsSync(abs('public/assets/icon.ico')), 'public/assets/icon.ico must exist');
});

test('scripts/start.js: falls back to Edge --app mode', () => {
  const start = read('scripts/start.js');
  assert.match(start, /--app=/, 'scripts/start.js must launch Edge with --app=');
  assert.match(start, /msedge/i, 'scripts/start.js must probe for msedge.exe');
  assert.match(start, /Edge/i, 'scripts/start.js must retain the Microsoft Edge fallback branch');
});

test('port selection split: src/desktop/main.js probes 4319-4339; scripts/start.js uses PORT env with 4319 default', () => {
  const main = read('src/desktop/main.js');
  const start = read('scripts/start.js');

  // Electron main owns the 4319-4339 port-range probe (preferred port, range end, helper, loop, ephemeral fallback).
  assert.match(main, /\bPREFERRED_PORT\s*=\s*4319\b/, 'src/desktop/main.js must define PREFERRED_PORT = 4319');
  assert.match(main, /\bPORT_RANGE_END\s*=\s*4339\b/, 'src/desktop/main.js must define PORT_RANGE_END = 4339');
  assert.match(main, /function\s+isPortFree\s*\(/, 'src/desktop/main.js must probe port availability with isPortFree()');
  assert.match(main, /function\s+pickPort\s*\(/, 'src/desktop/main.js must select a port via pickPort()');
  assert.match(
    main,
    /for\s*\(\s*(?:let|var)\s+\w+\s*=\s*PREFERRED_PORT\s*;\s*\w+\s*<=\s*PORT_RANGE_END\s*;\s*\w+\s*\+=\s*1\s*\)/,
    'src/desktop/main.js must loop across the 4319-4339 range'
  );
  assert.match(main, /\bephemeralPort\s*\(/, 'src/desktop/main.js must fall back to an OS-assigned ephemeral port');

  // Dev launcher intentionally uses a single PORT env value defaulting to 4319 (no range probe).
  assert.match(start, /process\.env\.PORT\b/, 'scripts/start.js must read process.env.PORT');
  assert.match(
    start,
    /\bPORT\s*=\s*Number\(\s*process\.env\.PORT\s*\)\s*\|\|\s*4319\b/,
    'scripts/start.js must default PORT to 4319'
  );
  assert.match(start, /PORT\s*:\s*String\(\s*PORT\s*\)/, 'scripts/start.js must pass PORT to the spawned server');
});

test('scripts/sync-once.js: requires ledger and calls init(), syncNow(), close()', () => {
  const sync = read('scripts/sync-once.js');
  assert.match(sync, /require\(\s*['"]\.\.\/src\/server\/ledger(?:\.js)?['"]\s*\)/, 'sync-once must require ../src/server/ledger');
  for (const method of ['init', 'syncNow', 'close']) {
    assert.match(sync, new RegExp(`\\.${method}\\s*\\(`), `sync-once must call ledger.${method}()`);
  }
});

/* -------------------------------------------------------------------------- */
/* 7. No runtime external network calls                                       */
/* -------------------------------------------------------------------------- */

test('src/ and scripts/ contain no non-loopback http(s) URLs (only 127.0.0.1/localhost and SVG namespace allowed)', (t) => {
  const files = [
    ...walkFiles(path.join(ROOT, 'src')),
    ...walkFiles(path.join(ROOT, 'scripts')),
  ];
  assert.ok(files.length > 0, 'expected files under src/ and scripts/');

  const LOOPBACK_URL = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?=$|[:/?#])/i;
  const SVG_NS_URL = /^https?:\/\/www\.w3\.org\/2000\/svg(?:[/?#]|$)/i;
  const violations = [];
  let urlCount = 0;

  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    for (const match of src.matchAll(/https?:\/\/[^\s'"`<>)]+/g)) {
      urlCount += 1;
      const rawUrl = match[0];
      const candidate = rawUrl.replace(/[.,;:!?]+$/, '');
      if (LOOPBACK_URL.test(candidate) || SVG_NS_URL.test(candidate)) continue;
      const line = src.slice(0, match.index).split('\n').length;
      violations.push(`${relOf(file)}:${line}: ${rawUrl}`);
    }
  }

  t.diagnostic(`network URL scan: ${files.length} files, ${urlCount} http(s) URL occurrences, ${violations.length} non-loopback`);
  assert.deepEqual(
    violations,
    [],
    `non-loopback http(s) URLs found in runtime source:\n${violations.join('\n')}`
  );
});

'use strict';

// LarpCode Usage - dev convenience launcher (`npm start`).
//
// 1. If http://127.0.0.1:<PORT||4319>/api/status already answers with { ok: true },
//    reuse that server: open a window for it and exit.
// 2. Otherwise, if Electron is installed (and LCU_FORCE_EDGE is not "1"), hand
//    off to the Electron desktop shell and exit. Electron's main process owns the
//    API server child (probing ports 4319-4339), the window, and cleanup on quit.
// 3. If Electron is missing or fails to launch (or LCU_FORCE_EDGE=1), spawn
//    `node src/server/server.js` with inherited stdio, wait for readiness, open
//    the UI (Edge app mode, else the default browser) and stay in the foreground
//    until Ctrl+C. The server child is killed on exit so no orphan node process
//    is left behind.

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SERVER_ENTRY = path.join(ROOT, 'src', 'server', 'server.js');
const PORT = Number(process.env.PORT) || 4319;
const APP_ORIGIN = 'http://127.0.0.1:' + PORT;
const APP_URL = APP_ORIGIN + '/';
const STATUS_URL = APP_ORIGIN + '/api/status';
const READY_TIMEOUT_MS = 15000;
const READY_INTERVAL_MS = 300;
const STATUS_BODY_LIMIT = 256 * 1024;

let serverChild = null;
let ready = false;
let earlyExit = null;
let shuttingDown = false;

function log(message) {
  process.stdout.write('[larpcode-usage] ' + message + '\n');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// GET /api/status -> true only for HTTP 200 with JSON body { ok: true }.
function checkStatus() {
  return new Promise((resolve) => {
    let settled = false;
    let body = '';
    const done = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    const req = http.get(STATUS_URL, { timeout: 1500 }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return done(false);
      }
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        if (body.length < STATUS_BODY_LIMIT) body += chunk;
      });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          done(Boolean(parsed && parsed.ok === true));
        } catch (_) {
          done(false);
        }
      });
      res.on('error', () => done(false));
    });
    req.on('timeout', () => {
      req.destroy();
      done(false);
    });
    req.on('error', () => done(false));
  });
}

async function waitForReady(isAborted) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  for (;;) {
    if (await checkStatus()) return true;
    if (isAborted()) return false;
    if (Date.now() >= deadline) return false;
    await sleep(READY_INTERVAL_MS);
  }
}

function findElectron() {
  const exeName = process.platform === 'win32' ? 'electron.exe' : 'electron';
  const exe = path.join(ROOT, 'node_modules', 'electron', 'dist', exeName);
  return fs.existsSync(exe) ? exe : '';
}

function findEdge() {
  if (process.platform !== 'win32') return '';
  const bases = [
    process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
    process.env.ProgramFiles || 'C:\\Program Files',
  ];
  for (const base of bases) {
    const candidate = path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return '';
}

// Spawn a detached process and resolve once it actually started. The child is
// unreferenced so it keeps running after this launcher exits.
function launchDetached(command, args) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(command, args, { cwd: ROOT, detached: true, stdio: 'ignore' });
    } catch (err) {
      resolve({ ok: false, error: err });
      return;
    }
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    child.once('error', (err) => finish({ ok: false, error: err }));
    child.once('spawn', () => {
      child.unref();
      finish({ ok: true });
    });
  });
}

async function openUi({ skipElectron = process.env.LCU_FORCE_EDGE === '1' } = {}) {
  const electron = skipElectron ? '' : findElectron();
  if (electron) {
    const result = await launchDetached(electron, [ROOT]);
    if (result.ok) {
      log('Opened desktop window with Electron.');
      return;
    }
    log('Electron launch failed (' + result.error.message + '); trying next option.');
  }

  const edge = findEdge();
  if (edge) {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const profileDir = path.join(localAppData, 'LarpCodeUsage', 'edge-profile');
    try {
      fs.mkdirSync(profileDir, { recursive: true });
    } catch (_) {
      // Edge will create or reuse whatever profile directory it can.
    }
    const result = await launchDetached(edge, [
      '--app=' + APP_ORIGIN,
      '--window-size=1480,960',
      '--user-data-dir=' + profileDir,
    ]);
    if (result.ok) {
      log('Opened app window with Microsoft Edge.');
      return;
    }
    log('Edge launch failed (' + result.error.message + '); trying the default browser.');
  }

  let command = 'xdg-open';
  let args = [APP_URL];
  if (process.platform === 'win32') {
    command = 'cmd';
    args = ['/c', 'start', '', APP_URL];
  } else if (process.platform === 'darwin') {
    command = 'open';
  }
  const result = await launchDetached(command, args);
  if (result.ok) {
    log('Opened the default browser at ' + APP_URL);
  } else {
    log('Could not open a window automatically. Open ' + APP_URL + ' manually.');
  }
}

function killProcessTree(pid) {
  if (!pid) return;
  if (process.platform === 'win32') {
    try {
      spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 5000,
      });
    } catch (_) {
      // Fall through to child.kill() in stopServer().
    }
  } else {
    try {
      process.kill(pid, 'SIGTERM');
    } catch (_) {
      // Already gone.
    }
  }
}

function stopServer() {
  const child = serverChild;
  serverChild = null;
  if (!child) return;
  if (child.pid) killProcessTree(child.pid);
  try {
    child.kill();
  } catch (_) {
    // Already gone.
  }
}

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  stopServer();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGHUP', shutdown);
// Last-resort cleanup if the process exits for any other reason.
process.on('exit', () => {
  const child = serverChild;
  serverChild = null;
  if (child && child.pid) killProcessTree(child.pid);
});

async function main() {
  if (await checkStatus()) {
    log('LarpCode Usage server is already running at ' + APP_URL);
    await openUi();
    return;
  }

  // Prefer handing off to the Electron desktop shell before starting our own
  // server, so there is only one server child and one port, owned by Electron.
  let skipElectron = process.env.LCU_FORCE_EDGE === '1';
  if (!skipElectron) {
    const electron = findElectron();
    if (electron) {
      const result = await launchDetached(electron, [ROOT]);
      if (result.ok) {
        log('Opened desktop window with Electron.');
        return;
      }
      log('Electron launch failed (' + result.error.message + '); falling back to the local server and browser.');
      skipElectron = true;
    }
  }

  if (!fs.existsSync(SERVER_ENTRY)) {
    log('Server entry point not found: ' + SERVER_ENTRY);
    process.exitCode = 1;
    return;
  }

  log('Starting local API server: node src/server/server.js (port ' + PORT + ')');
  let child;
  try {
    child = spawn(process.execPath, [SERVER_ENTRY], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(PORT) },
      stdio: 'inherit',
    });
  } catch (err) {
    log('Could not start the API server: ' + err.message);
    process.exitCode = 1;
    return;
  }
  serverChild = child;

  child.on('error', (err) => {
    if (serverChild === child) serverChild = null;
    earlyExit = 'spawn error: ' + err.message;
  });

  child.on('exit', (code, signal) => {
    if (serverChild === child) serverChild = null;
    const detail = 'exit code ' + (code === null ? 'null' : code) + (signal ? ', signal ' + signal : '');
    if (shuttingDown) return;
    if (!ready) {
      earlyExit = detail;
      return;
    }
    log('Local API server stopped (' + detail + ').');
    process.exit(typeof code === 'number' ? code : 0);
  });

  const ok = await waitForReady(() => earlyExit !== null || shuttingDown);
  if (shuttingDown) return;

  if (!ok) {
    stopServer();
    if (earlyExit) {
      log('Local API server failed to start (' + earlyExit + ').');
    } else {
      log('Local API server did not become ready within ' + Math.round(READY_TIMEOUT_MS / 1000) + ' seconds.');
    }
    process.exitCode = 1;
    return;
  }

  ready = true;
  log('Server ready at ' + APP_URL);
  await openUi({ skipElectron });
  log('Server is running. Keep this window open while using the dashboard; press Ctrl+C to stop.');
}

main().catch((err) => {
  log('Unexpected error: ' + (err && err.stack ? err.stack : String(err)));
  stopServer();
  process.exitCode = 1;
});

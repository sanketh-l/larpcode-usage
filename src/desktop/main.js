'use strict';

// LarpCode Usage - Electron main process.
// Owns one BrowserWindow and a private, loopback-only API server child process.

const { app, BrowserWindow, Menu, dialog } = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

// Packaged builds use asar: false, so __dirname is the real
// <install>/resources/app/src/desktop directory and ROOT is <install>/resources/app.
const ROOT = path.join(__dirname, '..', '..');
const SERVER_ENTRY = path.join(ROOT, 'src', 'server', 'server.js');
const ICON_PATH = path.join(ROOT, 'public', 'assets', 'icon.ico');
const APP_TITLE = 'LarpCode Usage';
const APP_ID = 'com.larpcode.usage';
const PREFERRED_PORT = 4319;
const PORT_RANGE_END = 4339;
const READY_TIMEOUT_MS = 45000;
const READY_INTERVAL_MS = 300;
const SERVER_LOG_LIMIT = 4000;

let mainWindow = null;
let serverChild = null;
let serverPort = 0;
let serverExited = false;
let serverExitDetail = '';
let serverLog = '';
let startupPhase = true;
let isQuitting = false;

function appendServerLog(chunk) {
  serverLog = (serverLog + String(chunk)).slice(-SERVER_LOG_LIMIT);
}

function tail(text, max) {
  const trimmed = String(text || '').trim();
  return trimmed.length > max ? '...' + trimmed.slice(-max) : trimmed;
}

function errorText(err) {
  return err && err.message ? err.message : String(err);
}

// Kill the API server child (and anything it spawned). Safe to call repeatedly.
function killServer() {
  const child = serverChild;
  if (!child) return;
  serverChild = null;
  const pid = child.pid;
  if (pid && process.platform === 'win32') {
    try {
      spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 5000,
      });
    } catch (_) {
      // Best effort; child.kill() below is the fallback.
    }
  }
  try {
    child.kill();
  } catch (_) {
    // Already gone.
  }
}

// ---------------------------------------------------------------------------
// Port selection: prefer 4319, then probe 4319..4339, then ask the OS.
// ---------------------------------------------------------------------------

function isPortFree(port) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.unref();
    tester.once('error', () => resolve(false));
    tester.once('listening', () => {
      tester.close(() => resolve(true));
    });
    tester.listen({ port, host: '127.0.0.1', exclusive: true });
  });
}

function ephemeralPort() {
  return new Promise((resolve, reject) => {
    const tester = net.createServer();
    tester.unref();
    tester.once('error', reject);
    tester.once('listening', () => {
      const address = tester.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      tester.close(() => resolve(port));
    });
    tester.listen({ port: 0, host: '127.0.0.1', exclusive: true });
  });
}

async function pickPort() {
  for (let port = PREFERRED_PORT; port <= PORT_RANGE_END; port += 1) {
    if (await isPortFree(port)) return port;
  }
  return ephemeralPort();
}

// ---------------------------------------------------------------------------
// Server readiness polling
// ---------------------------------------------------------------------------

function probeStatus(port) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    const req = http.get(
      { host: '127.0.0.1', port, path: '/api/status', timeout: 1500 },
      (res) => {
        res.resume();
        done(res.statusCode === 200);
      }
    );
    req.on('timeout', () => {
      req.destroy();
      done(false);
    });
    req.on('error', () => done(false));
  });
}

async function waitForServer(port, timeoutMs, isAborted) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (isAborted()) return false;
    if (await probeStatus(port)) return true;
    if (isAborted()) return false;
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, READY_INTERVAL_MS));
  }
}

// ---------------------------------------------------------------------------
// In-window error page (data: URL, CSP-locked, no external resources)
// ---------------------------------------------------------------------------

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      default: return '&#39;';
    }
  });
}

function errorPageUrl(port, heading, detail) {
  const origin = 'http://127.0.0.1:' + port;
  const html = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>' + escapeHtml(APP_TITLE) + ' \u2014 Server unavailable</title>',
    '<style>',
    'html,body{height:100%;margin:0}',
    'body{display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;',
    'background:#F3EFE5;color:#231F1A;font:15px/1.55 "Segoe UI",system-ui,sans-serif}',
    'main{max-width:580px;padding:32px 36px;background:#FFFDF8;border:1px solid #E4DCCB;',
    'border-radius:16px;box-shadow:0 12px 32px rgba(35,31,26,.08)}',
    'h1{margin:0 0 10px;font-size:20px;line-height:1.25}p{margin:0 0 12px}',
    'pre{margin:14px 0;padding:12px 14px;background:#F3EFE5;border-radius:8px;',
    'font:12px/1.5 Consolas,monospace;white-space:pre-wrap;word-break:break-word;',
    'max-height:180px;overflow:auto}',
    'a{color:#B4532A;font-weight:600}',
    '</style></head><body><main>',
    '<h1>' + escapeHtml(heading) + '</h1>',
    '<p>The LarpCode Usage dashboard could not reach its local server. ' +
      'Close this window and reopen LarpCode Usage from the Desktop shortcut.</p>',
    detail ? '<pre>' + escapeHtml(detail) + '</pre>' : '',
    '<p><a href="' + origin + '/">Try ' + origin + '/ again</a></p>',
    '</main></body></html>',
  ].join('');
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
}

function showRuntimeFailure(heading, detail) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.loadURL(errorPageUrl(serverPort, heading, detail));
    return;
  }
  try {
    dialog.showErrorBox(APP_TITLE, heading + '\n\n' + detail);
  } catch (_) {
    // Nothing else we can do.
  }
  isQuitting = true;
  killServer();
  app.quit();
}

function failStartup(message) {
  startupPhase = false;
  isQuitting = true;
  killServer();
  try {
    dialog.showErrorBox(APP_TITLE + ' could not start', message);
  } catch (_) {
    // Ignore dialog failures; we still exit non-zero.
  }
  app.exit(1);
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------

function createWindow(port) {
  const origin = 'http://127.0.0.1:' + port;
  const options = {
    width: 1480,
    height: 960,
    minWidth: 1120,
    minHeight: 740,
    backgroundColor: '#F3EFE5',
    show: false,
    autoHideMenuBar: true,
    title: APP_TITLE,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  };
  if (fs.existsSync(ICON_PATH)) options.icon = ICON_PATH;

  const win = new BrowserWindow(options);
  mainWindow = win;
  win.setMenuBarVisibility(false);

  // Security: no popups, no navigation away from our own loopback origin, no webviews.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    let targetOrigin = '';
    try {
      targetOrigin = new URL(targetUrl).origin;
    } catch (_) {
      targetOrigin = '';
    }
    if (targetOrigin !== origin) event.preventDefault();
  });
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || isQuitting || errorCode === -3) return; // -3 = ERR_ABORTED (superseded navigation)
    const target = String(validatedURL || '');
    if (target !== origin && !target.startsWith(origin + '/')) return;
    showRuntimeFailure(
      'The dashboard could not be loaded',
      (errorDescription || 'Load failed') + ' (error ' + errorCode + ')\n' + target
    );
  });

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.show();
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  win.loadURL(origin + '/');
}

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

// Environment for the API server child. Dev runs keep the existing behavior
// (the server uses LARPCODE_USAGE_DATA_DIR if set, otherwise <project>/data).
// Packaged runs always point at %APPDATA%\LarpCode Usage\data so user data is
// writable and survives upgrades/uninstall outside the install folder.
function serverEnv(port) {
  const env = { ...process.env, PORT: String(port), ELECTRON_RUN_AS_NODE: '1' };
  if (app.isPackaged) {
    env.LARPCODE_USAGE_DATA_DIR = path.join(app.getPath('userData'), 'data');
  }
  return env;
}

async function start() {
  Menu.setApplicationMenu(null);

  let port;
  try {
    port = await pickPort();
  } catch (err) {
    return failStartup('No free local port could be found for the API server.\n\n' + errorText(err));
  }
  if (isQuitting) return;
  if (!port) return failStartup('No free local port could be found for the API server.');

  if (!fs.existsSync(SERVER_ENTRY)) {
    return failStartup(
      'The API server entry point is missing:\n' + SERVER_ENTRY +
      '\n\nReinstall LarpCode Usage or run it from the project folder.'
    );
  }

  serverPort = port;
  const env = serverEnv(port);

  let child;
  try {
    child = spawn(process.execPath, [SERVER_ENTRY], {
      cwd: ROOT,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
  } catch (err) {
    return failStartup('The local API server could not be started.\n\n' + errorText(err));
  }
  serverChild = child;

  child.stdout.on('data', appendServerLog);
  child.stderr.on('data', appendServerLog);

  child.on('error', (err) => {
    serverExited = true;
    serverExitDetail = 'spawn error: ' + errorText(err);
    if (!startupPhase && !isQuitting) {
      showRuntimeFailure('The local server stopped unexpectedly', serverExitDetail);
    }
  });

  child.on('exit', (code, signal) => {
    if (serverChild === child) serverChild = null;
    serverExited = true;
    serverExitDetail = 'exit code ' + (code === null ? 'null' : code) + (signal ? ', signal ' + signal : '');
    if (startupPhase || isQuitting) return;
    showRuntimeFailure(
      'The local server stopped unexpectedly',
      'The local API server for LarpCode Usage exited (' + serverExitDetail + ').' +
      (tail(serverLog, 800) ? '\n\n' + tail(serverLog, 800) : '')
    );
  });

  const ready = await waitForServer(port, READY_TIMEOUT_MS, () => serverExited || isQuitting);
  if (isQuitting) return;

  if (!ready) {
    const logTail = tail(serverLog, 1200);
    const summary = serverExited
      ? 'The local API server stopped before it became ready (' + (serverExitDetail || 'unknown reason') + ').'
      : 'The local API server did not respond at http://127.0.0.1:' + port + '/api/status within ' +
        Math.round(READY_TIMEOUT_MS / 1000) + ' seconds.';
    return failStartup(summary + (logTail ? '\n\nServer output:\n' + logTail : ''));
  }

  startupPhase = false;
  createWindow(port);
}

// ---------------------------------------------------------------------------
// App lifecycle: single instance lock, quit cleanup
// ---------------------------------------------------------------------------

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  // Another instance already owns the app; it will be asked to focus its window.
  app.quit();
} else {
  if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

  app.on('second-instance', () => {
    const win = mainWindow;
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    if (!win.isVisible()) {
      if (win.webContents.isLoadingMainFrame()) {
        win.once('ready-to-show', () => {
          if (!win.isDestroyed()) {
            win.show();
            win.focus();
          }
        });
      } else {
        win.show();
      }
    }
    win.focus();
  });

  app.whenReady().then(start).catch((err) => {
    failStartup('Unexpected startup error.\n\n' + (err && err.stack ? err.stack : String(err)));
  });

  app.on('window-all-closed', () => {
    isQuitting = true;
    killServer();
    app.quit();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    killServer();
  });

  app.on('quit', () => {
    killServer();
  });

  process.on('exit', () => {
    killServer();
  });
}

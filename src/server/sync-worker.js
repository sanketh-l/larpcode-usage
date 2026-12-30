'use strict';

/**
 * LarpCode Usage — sync worker entry point.
 *
 * Runs the full ledger sync on a worker thread so the HTTP event loop stays
 * responsive. All inputs (ledger path, source path, sync timestamp) come from
 * the main process message; this file never reads settings, env or URLs and
 * never logs.
 */

const { parentPort } = require('node:worker_threads');
const { syncLedgerFile } = require('./ledger');

parentPort.on('message', async (msg) => {
  if (!msg || msg.type !== 'sync') return;

  // Optional test-only delay (production never passes delayMs).
  const delayMs = Number(msg.delayMs);
  if (Number.isFinite(delayMs) && delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  try {
    const { failure } = syncLedgerFile({
      ledgerPath: msg.ledgerPath,
      srcPath: msg.srcPath,
      syncAt: msg.syncAt,
    });
    parentPort.postMessage({
      type: 'result',
      id: msg.id,
      ok: !failure,
      crashed: false,
      error: failure ? String(failure.message || failure) : '',
    });
  } catch (err) {
    parentPort.postMessage({
      type: 'result',
      id: msg.id,
      ok: false,
      crashed: true,
      error: String((err && err.message) || err),
    });
  }
});

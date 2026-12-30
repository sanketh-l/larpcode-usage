'use strict';

// LarpCode Usage - one-shot ledger sync (`npm run sync`).
// Opens the ledger directly (no HTTP server), runs one sync from LarpCode's
// read-only source database, prints the resulting status as compact JSON and
// closes the ledger again.

const path = require('node:path');
const { Ledger } = require('../src/server/ledger.js');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.LARPCODE_USAGE_DATA_DIR || path.join(ROOT, 'data');

async function main() {
  const ledger = new Ledger({ dataDir: DATA_DIR });
  let status;
  try {
    ledger.init();
    await ledger.syncNow();
    status = ledger.getStatus();
  } finally {
    try {
      ledger.close();
    } catch (_) {
      // Closing an already-closed or partially opened ledger is fine.
    }
  }
  process.stdout.write(JSON.stringify(status) + '\n');
}

main().catch((err) => {
  process.stderr.write('sync-once failed: ' + (err && err.message ? err.message : String(err)) + '\n');
  process.exitCode = 1;
});

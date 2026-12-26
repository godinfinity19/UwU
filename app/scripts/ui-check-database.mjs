#!/usr/bin/env node
// The database behind the page checks: none. It stands where the Worker under check looks for one, writes down whoever
// asks, and refuses. The checks open the design preview, which asks no database (`lib/database/door.ts`), so a line in
// its file is a page that got past that rule. On 2026-12-26 it was the sign-in page, asking the project the product had
// left about Google at every look, 79 times in a day (ISSUES `BUG-124`).
//
//   node scripts/ui-check-database.mjs <port> <file to write the asks to>

import { appendFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

const [port, asks] = process.argv.slice(2);
if (!port || !asks) {
  console.error('usage: ui-check-database.mjs <port> <file>');
  process.exit(2);
}

writeFileSync(asks, '');
createServer((request, response) => {
  // the path alone: a query may hold what somebody typed
  appendFileSync(asks, `${request.method} ${new URL(request.url ?? '/', 'http://database').pathname}\n`);
  request.resume();
  response.writeHead(403, { 'content-type': 'application/json' }).end('{"message":"no database stands behind the page checks"}');
}).listen(Number(port), '127.0.0.1');

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';

const SCRIPT = fileURLToPath(new URL('./ui-check-worker.sh', import.meta.url));
const PAGE_CHECKS = fileURLToPath(new URL('./ui-check.mjs', import.meta.url));

/** The Worker's place: answers on the port it is given, and keeps the settings it was started with. */
const WORKER = `#!/usr/bin/env node
const { createServer } = require('node:http');
require('node:fs').writeFileSync(process.env.SETTINGS_FILE, JSON.stringify(process.argv.slice(2)));
createServer((request, response) => response.end('{}')).listen(Number(process.argv[process.argv.indexOf('--port') + 1]));
`;

/** The checks' place: ends as told, and asks the database the Worker was given when it is to leak. */
const CHECKS = `#!/usr/bin/env node
const settings = JSON.parse(require('node:fs').readFileSync(process.env.SETTINGS_FILE, 'utf8'));
const own = settings.find((one) => one.startsWith('OWN_DATABASE:')).slice('OWN_DATABASE:'.length);
const asked = process.env.LEAKS ? fetch(JSON.parse(own).url + '/auth/v1/settings?apikey=typed') : Promise.resolve();
asked.then(() => process.exit(Number(process.env.CHECKS_END ?? 0)));
`;

/** Two free ports beside each other: the script takes the one after its own for the database. @returns {Promise<number>} */
async function freePair() {
  const isFree = (/** @type {number} */ port) =>
    new Promise((resolve) => {
      const probe = createServer().once('error', () => resolve(false));
      probe.listen(port, () => probe.close(() => resolve(true)));
    });
  for (let port = 18_787; port < 19_787; port += 2) if ((await isFree(port)) && (await isFree(port + 1))) return port;
  throw new Error('no two free ports beside each other');
}

// the script stands on setsid and process groups, which a Windows computer has not
describe('the page checks ask no database (BUG-124)', { skip: process.platform !== 'linux' }, () => {
  /** @type {string} */
  let folder;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), 'ui-check-'));
    for (const [name, text] of [['npx', WORKER], ['npm', CHECKS]]) {
      writeFileSync(join(folder, name), text);
      chmodSync(join(folder, name), 0o755);
    }
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  /** @param {Record<string, string>} [how] */
  const run = async (how = {}) => {
    const { GITHUB_ACTIONS: _, ...env } = process.env;
    const settings = join(folder, 'settings.json');
    const port = String(await freePair());
    return spawnSync('bash', [SCRIPT], {
      encoding: 'utf8',
      env: { ...env, PATH: `${folder}:${process.env.PATH}`, RUNNER_TEMP: folder, UI_CHECK_PORT: port, SETTINGS_FILE: settings, ...how },
    });
  };

  it('passes when the pages asked none', async () => {
    const ended = await run();
    assert.equal(ended.status, 0, ended.stderr);
  });

  it('stops, and names what was asked without what was typed, when one did', async () => {
    const ended = await run({ LEAKS: 'yes' });
    assert.equal(ended.status, 1);
    assert.match(ended.stderr, /asked a database 1 time\(s\) \(GET \/auth\/v1\/settings\)/);
    assert.doesNotMatch(ended.stderr, /typed/);
  });

  it('keeps a finding of the checks themselves', async () => {
    assert.equal((await run({ CHECKS_END: '3' })).status, 3);
  });
});

describe('the page checks want an app that was given a database (ME-111)', () => {
  /** What they end with against an app whose health says this; no browser is there to start. @param {object} health */
  const against = async (health) => {
    const app = createHttpServer((request, response) => response.end(JSON.stringify(health))).listen(0, '127.0.0.1');
    await once(app, 'listening');
    const address = /** @type {import('node:net').AddressInfo} */ (app.address());
    const checks = spawn(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', PAGE_CHECKS], {
      env: { ...process.env, UI_CHECK_URL: `http://127.0.0.1:${address.port}`, UI_CHECK_ONLY: 'pages', UI_CHECK_CHROME: '/no/browser' },
    });
    let said = '';
    checks.stderr.on('data', (words) => (said += words));
    const [status] = await once(checks, 'close');
    app.close();
    return { status, said };
  };

  it('stops at once and says which setting is missing', async () => {
    const { status, said } = await against({ databaseConfigured: false });
    assert.equal(status, 1);
    assert.match(said, /started without a database.*OWN_DATABASE/s);
    assert.doesNotMatch(said, /no\/browser/);
  });

  it('goes on to its browser when the app has one', async () => {
    const { said } = await against({ databaseConfigured: true });
    assert.match(said, /no\/browser/);
  });
});

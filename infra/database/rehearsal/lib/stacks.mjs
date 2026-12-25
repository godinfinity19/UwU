// The two database stacks of the rehearsal: the product's own stack files, each under a project name and networks of its
// own. OLD stands in for today's hosted project (signs ES256, no door); NEW is our server's (HS256, reached by the door).
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { makeSigningKey } from './keys.mjs'
import { docker, run, until } from './shell.mjs'

export const PROJECTS = { old: 'uwu-rehearse-old', new: 'uwu-rehearse-new' }

const envFile = (path) =>
  Object.fromEntries(
    readFileSync(path, 'utf8')
      .split('\n')
      .filter((line) => line.includes('=') && !line.startsWith('#'))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  )

function override({ side, port, door, dbPort, oldKeys }) {
  const net = (name) => `uwu_rehearse_${side}_${name}`
  const lines = [
    'services:',
    '  auth:',
    "    extra_hosts: ['mail-sink:host-gateway']",
  ]
  if (side === 'old' && oldKeys) {
    // as the hosted service does it: its own public address, its own links, and it signs with its own ES256 key
    lines.push(
      '    environment:',
      `      API_EXTERNAL_URL: http://localhost:${port}`,
      ...['CONFIRMATION', 'RECOVERY', 'INVITE', 'EMAIL_CHANGE'].map((k) => `      GOTRUE_MAILER_URLPATHS_${k}: /auth/v1/verify`),
      `      GOTRUE_JWT_KEYS: '${oldKeys.auth}'`,
      '  rest:',
      '    environment:',
      `      PGRST_JWT_SECRET: '${oldKeys.verify}'`,
      '  storage:',
      '    environment:',
      `      JWT_JWKS: '${oldKeys.verify}'`,
    )
  }
  if (dbPort) lines.push('  db:', `    ports: ['127.0.0.1:${dbPort}:5432']`, '    networks: {pub: {}}')
  lines.push(
    '  gateway:',
    `    ports: ['127.0.0.1:${port}:${door ? 8001 : 8000}']`,
    '    networks: {pub: {}}',
    'networks:',
    `  data: {name: ${net('data')}, internal: true}`,
    `  door: {name: ${net('door')}, internal: true}`,
    `  out: {name: ${net('out')}}`,
    `  pub: {name: ${net('pub')}}`,
  )
  return lines.join('\n') + '\n'
}

/** A side's folder, ready for `install.sh`: the stack files, the mails and the settings of this rehearsal. */
function prepare(context, side, settings) {
  const folder = join(context.work, side)
  mkdirSync(join(folder, 'socket'), { recursive: true })
  cpSync(context.stackSource, join(folder, 'stack'), { recursive: true })
  const site = context.siteUrl
  writeFileSync(
    join(folder, 'stack/settings.env'),
    [
      `SITE_URL=${site}`,
      `REDIRECTS=${site}/**`,
      `OLD_PUBLIC_KEYS='${JSON.stringify(settings.oldPublic ?? [])}'`,
      `SOCKET_FOLDER=${join(folder, 'socket')}`,
      'MAIL_HOST=mail-sink',
      `MAIL_PORT=${context.ports.mail}`,
      'MAIL_USER=support@example.test',
      'MAIL_NAME=UwUMat9',
      'ALERT_HOST=',
      'COPIES_URL=',
      ...(side === 'new'
        ? [
            `OLD_DATABASE='host=localhost port=${context.ports.oldDb} dbname=postgres user=uwu_copy'`,
            'OLD_ROOT=',
            `OLD_FILES=http://localhost:${context.ports.old}/storage/v1/object/`,
            `OUTER_URL=http://localhost:${context.ports.new}`,
          ]
        : []),
    ].join('\n') + '\n',
  )
  return join(folder, 'stack')
}

function install(context, side, folder) {
  const env = {
    UWU_STACK: PROJECTS[side],
    SUPPORT_MAIL_PASSWORD: 'no-such-password',
    COMPOSE_FILE: `${folder}/compose.yaml:${folder}/rehearsal.yaml`,
  }
  run('bash', [join(folder, 'install.sh')], { env, cwd: folder })
  return envFile(join(folder, 'secrets.env'))
}

/** Writes the override, installs, and reads the secrets the stack made for itself. */
function raise(context, side, { settings, oldKeys }) {
  const folder = prepare(context, side, settings)
  const port = context.ports[side]
  const dbPort = side === 'old' ? context.ports.oldDb : undefined
  writeFileSync(join(folder, 'rehearsal.yaml'), override({ side, port, door: side === 'new', dbPort, oldKeys }))
  return { side, folder, port, project: PROJECTS[side], secrets: install(context, side, folder) }
}

export function raiseStacks(context) {
  const signing = makeSigningKey()
  // OLD's verifiers need its own HS256 secret beside the public key: its secrets exist only once it has been installed
  const old = raise(context, 'old', { settings: {} })
  const ours = { kty: 'oct', kid: 'ours', alg: 'HS256', k: Buffer.from(old.secrets.JWT_SECRET).toString('base64url') }
  writeFileSync(
    join(old.folder, 'rehearsal.yaml'),
    override({
      side: 'old',
      port: old.port,
      door: false,
      dbPort: context.ports.oldDb,
      oldKeys: { auth: JSON.stringify([signing.signing, { ...ours, key_ops: ['verify'] }]), verify: JSON.stringify({ keys: [signing.published, ours] }) },
    }),
  )
  install(context, 'old', old.folder)
  const next = raise(context, 'new', { settings: { oldPublic: [signing.published] } })
  return { old, new: next, published: signing.published }
}

export function psql(stack, sql, { user = 'postgres' } = {}) {
  return docker(['exec', '-i', `${stack.project}-db-1`, 'psql', '-U', user, '-h', '/var/run/postgresql', '-d', 'postgres', '-XqAt', '-v', 'ON_ERROR_STOP=1'], { input: sql }).trim()
}

/** Every migration of the product but the one production does not have, each in a transaction, as production's role. */
export function migrate(context, stack) {
  const folder = join(context.repo, 'supabase/migrations')
  const files = run('ls', [folder]).split('\n').filter((name) => /^\d{4}_.*\.sql$/.test(name) && !name.startsWith('0046')).sort()
  for (const name of files) psql(stack, `begin;\n${readFileSync(join(folder, name), 'utf8')}\ncommit;`)
  psql(stack, "notify pgrst, 'reload schema'")
  return files
}

/** The role the server's copy reads the old database as, made by the product's own script. Returns its password. */
export function makeCopyRole(context, old) {
  const folder = join(context.work, 'copy-role')
  const sql = run('sh', [join(context.repo, 'infra/database/move/copy-role.sh'), join(context.repo, 'runtime/ops/deploy/scram-verifier.py')], { env: { UWU_DATABASE_FOLDER: folder } })
  psql(old, sql)
  return readFileSync(join(folder, 'copy-password'), 'utf8')
}

/** What production holds beside the product's schema, which the move carries: the record of its migrations. */
export function recordMigrations(stack, names) {
  const rows = names.map((name) => `('${name.slice(0, 4)}', '${name}')`).join(', ')
  psql(stack, `create schema if not exists supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key, name text); insert into supabase_migrations.schema_migrations values ${rows}`)
}

export async function answering(stack) {
  await until(`${stack.project} to answer`, async () => {
    const headers = stack.side === 'new' ? { 'x-uwu-door': stack.secrets.DOOR_KEY } : {}
    const answer = await fetch(`http://localhost:${stack.port}/rest/v1/organizations?select=id&limit=1`, {
      headers: { ...headers, apikey: stack.secrets.SERVICE_ROLE_KEY, authorization: `Bearer ${stack.secrets.SERVICE_ROLE_KEY}` },
    })
    return answer.ok
  })
}

export function takeDown() {
  for (const project of Object.values(PROJECTS)) {
    const ids = docker(['ps', '-aq', '--filter', `label=com.docker.compose.project=${project}`]).split('\n').filter(Boolean)
    if (ids.length) docker(['rm', '-fv', ...ids])
    const volumes = docker(['volume', 'ls', '-q', '--filter', `label=com.docker.compose.project=${project}`]).split('\n').filter(Boolean)
    if (volumes.length) docker(['volume', 'rm', ...volumes])
    const networks = docker(['network', 'ls', '-q', '--filter', `label=com.docker.compose.project=${project}`]).split('\n').filter(Boolean)
    if (networks.length) docker(['network', 'rm', ...networks])
  }
}

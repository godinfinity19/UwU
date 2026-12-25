// The Worker bundle under workerd. A change of phase is a restart with another DATABASE_PHASE, which is what a changed
// secret does. What the build bakes in is the stand-in for today's project, as the real build bakes in Supabase's.
import { spawn } from 'node:child_process'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { run, until } from './shell.mjs'

export function buildSite(context, stacks) {
  const app = join(context.repo, 'app')
  for (const file of ['.env', '.env.local', '.env.production', '.env.production.local', '.dev.vars']) {
    if (existsSync(join(app, file))) throw new Error(`${file} exists in app/: it would be baked into the rehearsal`)
  }
  rmSync(join(app, '.open-next'), { recursive: true, force: true })
  run('npm', ['run', 'cf:build'], {
    cwd: app,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: `http://localhost:${stacks.old.port}`,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: stacks.old.secrets.ANON_KEY,
      NEXT_PUBLIC_BUILD_SHA: 'rehearsal',
    },
  })
}

export function siteSecrets(context, stacks, keys) {
  return {
    SUPABASE_SERVICE_ROLE_KEY: stacks.old.secrets.SERVICE_ROLE_KEY,
    TOKEN_ENCRYPTION_KEY: keys.encryption,
    OWN_DATABASE: JSON.stringify({
      url: `http://localhost:${stacks.new.port}`,
      anonKey: stacks.new.secrets.ANON_KEY,
      serviceKey: stacks.new.secrets.SERVICE_ROLE_KEY,
      doorKey: stacks.new.secrets.DOOR_KEY,
    }),
    DASHBOARD_URL: '',
    // one host, as the local run of the Worker is: no address to split by
    APP_URL: '',
    COOKIE_DOMAIN: '',
    SENTRY_DSN: '',
  }
}

/** Starts the Worker with these secrets and the phase; `stop()` ends it. */
export async function startSite(context, secrets) {
  const app = join(context.repo, 'app')
  const envPath = join(context.work, 'site.env')
  writeFileSync(envPath, Object.entries(secrets).map(([name, value]) => `${name}='${value}'`).join('\n') + '\n', { mode: 0o600 })
  const child = spawn(
    'npx',
    ['wrangler', 'dev', '--local', '--config', 'wrangler.production.jsonc', '--port', String(context.ports.site), '--local-upstream', `localhost:${context.ports.site}`, '--env-file', envPath, '--test-scheduled', '--show-interactive-dev-session=false'],
    { cwd: app, detached: true, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  const log = []
  child.stdout.on('data', (chunk) => log.push(String(chunk)))
  child.stderr.on('data', (chunk) => log.push(String(chunk)))
  const stop = async () => {
    if (child.exitCode === null) {
      const gone = new Promise((done) => child.once('exit', done))
      process.kill(-child.pid, 'SIGTERM')
      await gone
    }
    await until('the port to be free', async () => {
      try {
        await fetch(`${context.siteUrl}/api/health`)
        return false
      } catch {
        return true
      }
    })
  }
  try {
    await until('the Worker to answer', async () => (await fetch(`${context.siteUrl}/api/health`)).status === 200, { ms: 90_000 })
  } catch (error) {
    await stop()
    throw new Error(`${error.message}\n${log.join('').slice(-2000)}`)
  }
  return { stop, log: () => log.join('') }
}

export const health = async (context) => (await fetch(`${context.siteUrl}/api/health`)).json()

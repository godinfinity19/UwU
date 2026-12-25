// Small ways to run a program and to wait for something to be true.
import { execFileSync, spawnSync } from 'node:child_process'

export function run(program, args, { input, env, cwd, quiet = false } = {}) {
  try {
    return execFileSync(program, args, {
      input,
      cwd,
      env: env ? { ...process.env, ...env } : process.env,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['pipe', 'pipe', quiet ? 'ignore' : 'pipe'],
    })
  } catch (error) {
    const said = `${error.stderr ?? ''}${error.stdout ?? ''}`.trim().split('\n').slice(-8).join('\n')
    throw new Error(`${program} ${args.slice(0, 4).join(' ')} failed:\n${said}`)
  }
}

/** As `run`, for a command whose refusal is an answer: its words and its exit code. */
export function ask(program, args, { env, cwd } = {}) {
  const said = spawnSync(program, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  return { code: said.status, said: `${said.stdout}${said.stderr}`.trim() }
}

export const docker = (args, options) => run('docker', args, options)

export const pause = (ms) => new Promise((done) => setTimeout(done, ms))

/** `check` again and again until it gives something, or the time is up. */
export async function until(what, check, { ms = 30_000, every = 300 } = {}) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    try {
      const found = await check()
      if (found) return found
    } catch (error) {
      last = error
    }
    await pause(every)
  }
  throw new Error(`gave up waiting for ${what}${last ? `: ${last.message}` : ''}`)
}

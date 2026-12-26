// The server's own two steps (`move/copy.sh`, `move/switch.sh`), run against the new stack as it runs them: settings from
// the stack's own file, secrets from the environment.
import { join } from 'node:path'

import { ask } from './shell.mjs'

function step({ context, stacks }, script, args) {
  const env = {
    UWU_STACK: stacks.new.project,
    UWU_PICTURE: join(context.work, 'picture'),
    SUPPORT_MAIL_PASSWORD: 'no-such-password',
    DATABASE_COPY_PASSWORD: context.copyPassword,
    SUPABASE_SERVICE_ROLE_KEY: stacks.old.secrets.SERVICE_ROLE_KEY,
    SHOW: '12',
  }
  return ask('bash', [join(stacks.new.folder, 'move', script), ...args], { env })
}

export const copy = (world, ...steps) => step(world, 'copy.sh', steps)
export const turn = (world, ...words) => step(world, 'switch.sh', words)

/**
 * `quiet`, asked again up to four times. A first refusal right after the pause may be a write made before it, whose
 * counters Postgres hands over up to ten seconds late; a second one ten seconds later is a writer.
 */
export function askQuiet(world, note = () => {}) {
  let said
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    said = copy(world, 'quiet')
    note(`quiet, asked ${attempt}: ${said.said}`)
    if (said.code === 0) break
  }
  return said
}

/** The whole copy and, when both sides said the same, the mark that this stack serves. */
export function copyAndGoLive(world) {
  const quiet = askQuiet(world)
  if (quiet.code !== 0) return quiet
  const copied = copy(world, 'take', 'lay', 'files', 'compare')
  if (copied.code !== 0) return copied
  const live = turn(world, 'live')
  return { code: live.code, said: `${copied.said}\n${live.said}` }
}

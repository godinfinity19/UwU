// C. The server's copy (`copy.sh quiet`, then `take lay files compare`), our own second look, and the stack marked as
// serving. A first refusal of `quiet` right after the pause may be a write made before it; a second one is a writer.
import { askQuiet, copy, turn } from '../lib/server.mjs'
import { psql } from '../lib/stacks.mjs'
import { compare } from './compare.mjs'

export async function walkC(world) {
  const { report } = world
  // a connection's recorded check, a quarter of an hour old by the time the site turns, as after a pause
  psql(world.stacks.old, "update public.engine_connections set last_tested_at = now() - interval '1 hour'")
  const quiet = askQuiet(world, (line) => report.note(line))
  report.ok(quiet.code === 0, `copy.sh quiet ended with ${quiet.code}`)
  const copied = copy(world, 'take', 'lay', 'files', 'compare')
  for (const line of copied.said.split('\n')) report.note(line)
  report.ok(copied.code === 0, `copy.sh take lay files compare ended with ${copied.code}`)
  compare(world, report)
  const ready = turn(world, 'ready')
  for (const line of ready.said.split('\n').filter((line) => line.startsWith('NOT'))) report.note(`switch.sh ready here: ${line}`)
  const live = turn(world, 'live')
  report.ok(live.code === 0, `switch.sh live: ${live.said.split('\n').join('; ')}`)
}

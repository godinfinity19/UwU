/**
 * The app's settings on our own server: one file a setting, named as the app names it, its bytes the
 * value. The folder lives in memory and is mounted read-only, so no value is in the image, in the
 * compose file or in what `docker inspect` prints. A setting that cannot be right stops the start, and
 * the server keeps the release it had.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const NAME = /^[A-Z][A-Z0-9_]*$/
const VALUE_MAX = 64 * 1024

/** What is wrong with a value, in words that never hold any of it; null when nothing is. */
function faultOf(value: string): string | null {
  if (value === '') return 'is empty'
  if (value.length > VALUE_MAX) return `is longer than ${VALUE_MAX} characters`
  return /[\r\n\0]/.test(value)
    ? 'holds a line break: a value is one line, without one at its end'
    : null
}

/** Every setting in `folder`. Throws for one that is no value, naming it and never what is in it. */
export function readSettings(folder: string): Record<string, string> {
  // what begins with a dot is a mount's own
  const names = readdirSync(folder).filter((name) => !name.startsWith('.'))
  return Object.fromEntries(
    names.map((name) => {
      if (!NAME.test(name)) throw new Error(`${name} is no setting’s name`)
      const value = readFileSync(join(folder, name), 'utf8')
      const fault = faultOf(value)
      if (fault) throw new Error(`the setting ${name} ${fault}`)
      return [name, value]
    }),
  )
}

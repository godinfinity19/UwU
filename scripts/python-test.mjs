#!/usr/bin/env node
// Run a folder of Python tests with whichever Python this machine has: `npm run media:test`, `npm run stack:test`.
// The programs they are for use the standard library only, so nothing is installed first.
import { spawnSync } from 'node:child_process'

const pythons = process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python']
const args = ['-m', 'unittest', 'discover', ...process.argv.slice(2)]

for (const python of pythons) {
  const run = spawnSync(python, args, { stdio: 'inherit' })
  if (run.error?.code === 'ENOENT') continue
  process.exit(run.status ?? 1)
}
console.error('these tests need Python 3.11 or newer, and none was found')
process.exit(1)

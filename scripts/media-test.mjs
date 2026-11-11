#!/usr/bin/env node
// Run the media service's tests (addons/media) with whichever Python this machine has.
// `npm run media:test`. The service uses the standard library only, so nothing is installed first.
import { spawnSync } from 'node:child_process'

const pythons = process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python']
const args = ['-m', 'unittest', 'discover', '-s', 'addons/media/tests', '-t', 'addons/media']

for (const python of pythons) {
  const run = spawnSync(python, args, { stdio: 'inherit' })
  if (run.error?.code === 'ENOENT') continue
  process.exit(run.status ?? 1)
}
console.error('media:test needs Python 3.11 or newer, and none was found')
process.exit(1)

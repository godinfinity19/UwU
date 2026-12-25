// The app's own code for what only it can make (a sealed secret, a signed event, a cover's ticket), bundled so plain
// Node can call it: a copy written here could agree with itself and not with the app.
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export async function loadAppCode(context) {
  const app = join(context.repo, 'app')
  const esbuild = createRequire(join(app, 'package.json'))('esbuild')
  const entry = join(context.work, 'entry.ts')
  writeFileSync(
    entry,
    [
      "export { encryptSecret } from '@/lib/crypto/encryption'",
      "export { signRunEvent } from '@/lib/live/run-signature'",
      "export { mintCoverTicket } from '@/lib/publishing/cover-ticket'",
    ].join('\n'),
  )
  writeFileSync(join(context.work, 'empty.js'), '')
  const outfile = join(context.work, 'app-code.mjs')
  await esbuild.build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    absWorkingDir: app,
    tsconfig: join(app, 'tsconfig.json'),
    alias: { 'server-only': join(context.work, 'empty.js'), '@': join(app, 'src') },
    nodePaths: [join(app, 'node_modules')],
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url)" },
    logLevel: 'error',
  })
  return import(pathToFileURL(outfile).href)
}

/**
 * One file out of a TypeScript entry and all it imports: the front as a release carries it, and the
 * Worker's gate for the trial of one (`scripts/try-release.mjs`). It imports nothing of ours, since plain
 * Node loads it for the scripts.
 */
// not a dependency of ours: the tools that build the Worker bring it, and the lockfile holds its version
import { build } from 'esbuild'

export async function bundle(entry: string, outfile: string): Promise<void> {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    // Next's guard against a server module in a browser's bundle, which plain Node has no use for: its own empty one
    alias: { 'server-only': 'next/dist/compiled/server-only/empty.js' },
    target: 'node22',
    logLevel: 'warning',
  })
}

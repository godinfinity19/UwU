import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

/**
 * What a page reads again and again, or waits on a platform, an engine or a model for, is never a server action (ADR-169).
 *
 * Next sends a page's server actions one at a time and none can be given up, so one that hangs holds every later one,
 * the publish included (ISSUES §3). These functions live in `'use server'` modules, where a client module that imports
 * one makes it an action without a word: each may be imported by its route alone.
 */

const SRC = fileURLToPath(new URL('..', import.meta.url))
const ROUTE_OF: Readonly<Record<string, string>> = {
  readClips: 'app/api/clips/[run]/route.ts',
  readPublishing: 'app/api/clips/[run]/publishing/route.ts',
  advancePublications: 'app/api/clips/[run]/publishing/route.ts',
  readWindowFacts: 'app/api/publishing-accounts/facts/route.ts',
  checkClipsReady: 'app/api/engines/[id]/clips/route.ts',
  listEngineWorkflows: 'app/api/engines/[id]/workflows/route.ts',
  viewEngineWorkflow: 'app/api/engines/[id]/workflows/[workflow]/route.ts',
  readChannelVideos: 'app/api/channel-videos/route.ts',
  findOwnVideo: 'app/api/channel-videos/find/route.ts',
  walkChannels: 'app/api/channel-videos/walk/route.ts',
  readVideoLink: 'app/api/channel-videos/link/route.ts',
  checkOwnFile: 'app/api/channel-videos/check/route.ts',
  readGoogleWay: 'app/api/google-way/route.ts',
  writeWords: 'app/api/clips/[run]/editor/[ask]/route.ts',
  writeHook: 'app/api/clips/[run]/editor/[ask]/route.ts',
  pickCoverMoment: 'app/api/clips/[run]/editor/[ask]/route.ts',
  paintCover: 'app/api/clips/[run]/editor/[ask]/route.ts',
}

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })

/** The names a module imports from others, types left out: `import { a, type B, c as d } from '…'`. */
function importedNames(text: string): string[] {
  return [...text.matchAll(/import\s*\{([^}]*)\}\s*from/g)].flatMap((found) =>
    (found[1] ?? '').split(',').map((name) => name.trim().split(/\s+as\s+/)[0] ?? ''),
  )
}

describe('what holds nothing else of a page', () => {
  const importers = new Map<string, string[]>([...Object.keys(ROUTE_OF), 'useTransition'].map((name) => [name, []]))
  for (const path of sources(SRC)) {
    for (const name of importedNames(readFileSync(path, 'utf8'))) importers.get(name)?.push(relative(SRC, path).split(sep).join('/'))
  }

  it.each(Object.entries(ROUTE_OF))('%s is reached through its route alone', (name, route) => {
    expect(importers.get(name)).toEqual([route])
  })

  // React shows no other transition, a change of page included, until every async one has ended (ISSUES §3): what a
  // press waits on goes through `useWork`. A form's action is a transition whatever it calls, so a form keeps the
  // hook that says it is under way; each of these asks our own database alone.
  it('a press waits in no React transition, forms aside', () => {
    expect([...importers.get('useTransition') ?? []].sort()).toEqual([
      'app/(dashboard)/account/account-form.tsx',
      'app/(dashboard)/settings/org-form.tsx',
      'app/(dashboard)/team/team-client.tsx',
      'components/shell/OrgSwitcher.tsx',
      'components/shell/Overlays.tsx',
    ])
  })
})

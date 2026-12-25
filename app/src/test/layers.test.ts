import { describe, expect, it } from 'vitest'

import { cyclesIn, nameOf, read, sourceFiles } from './import-graph'

/**
 * Which way the source may point, so that a page can be changed by changing only that page: `lib` stands on neither
 * `app` nor `components`, a component stands on no page's folder, and nothing reaches itself as it loads.
 */

/** Where each top folder may not reach. A type counts: whoever changes that file changes this one. */
const FORBIDDEN: Readonly<Record<string, readonly string[]>> = { lib: ['app', 'components'], components: ['app'] }

/** What still points the wrong way, each with why it stays. A line whose import is gone turns this red: take it out. */
const KNOWN: Readonly<Record<string, string>> = {
  // a type alone: an icon's name is a key of the drawings, which live with the component that draws them
  'lib/nav.ts -> components/ui/Icon.tsx': 'the navigation names its icons',
  // the dashboard's client store is a React provider: it belongs under components, where forty-five imports would follow
  'lib/workspace/provider.tsx -> components/uwu/useMascot.tsx': 'a toast is told to the mascot too',
  'lib/workspace/provider.tsx -> components/uwu/Uwu.tsx': 'the mascot state a toast asks for',
}

const top = (name: string): string => name.split('/')[0] ?? ''

const modules = new Map(sourceFiles().map((path) => [path, read(path)]))

describe('the layers of the source', () => {
  it('are reached only from above: lib by nothing of a page or a component, a component by nothing of a page', () => {
    const wrong = [...modules].flatMap(([path, module]) => {
      const from = nameOf(path)
      const barred = FORBIDDEN[top(from)] ?? []
      return [...module.imports, ...module.later].flatMap(({ source }) =>
        source !== null && barred.includes(top(nameOf(source))) ? [`${from} -> ${nameOf(source)}`] : [],
      )
    })
    expect(modules.size).toBeGreaterThan(500)
    expect([...new Set(wrong)].sort()).toEqual(Object.keys(KNOWN).sort())
  })

  it('hold no module that reaches itself as it loads', () => {
    const graph = new Map(
      [...modules].map(([path, module]) => [
        nameOf(path),
        module.imports.flatMap(({ source, typeOnly }) => (source === null || typeOnly ? [] : [nameOf(source)])),
      ]),
    )
    expect(cyclesIn(graph)).toEqual([])
  })

  it('would be told of a cycle, through however many modules, and of none where paths only meet again', () => {
    const meet = new Map([['a', ['b', 'c']], ['b', ['d']], ['c', ['d']], ['d', []]])
    expect(cyclesIn(meet)).toEqual([])
    const round = new Map([['a', ['b']], ['b', ['c']], ['c', ['a']]])
    expect(cyclesIn(round)).toEqual([['a', 'b', 'c', 'a']])
  })
})

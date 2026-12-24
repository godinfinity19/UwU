import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * No door starts or changes work on an engine around the start fence (ADR-199, `lib/ops/start-fence.ts`).
 *
 * A door that forgot its lease would start a run on a server already on its way to its owner, and nothing at that door
 * would show it: every other answer is the same. So the calls that start or change work on an engine are found in the
 * code, parsed with TypeScript, and each must stand inside the function handed to `startFenced`, to a function of the
 * same file that calls it, or to one of `HANDED`: a fence a file gives to the files that do its steps.
 */

const SRC = fileURLToPath(new URL('..', import.meta.url))
/**
 * The calls that start or change work on an engine: the template's own, the port's, and the publisher's send, which
 * reads a clip off it. A new one is added here.
 */
const STARTS: ReadonlySet<string> = new Set(['askToStart', 'askToBurn', 'setRunKey', 'installWorkflow', 'setWorkflowActive', 'removeWorkflow', 'publishTo'])
const FENCE = 'startFenced'
/** The fences one file hands to others, by the name they are called by, each with the file whose function it is. */
const HANDED: ReadonlyMap<string, string> = new Map([['startAndKeep', 'lib/automation/conductor.ts']])

const calledName = (call: ts.CallExpression): string | null => {
  if (ts.isIdentifier(call.expression)) return call.expression.text
  return ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : null
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node)
  node.forEachChild((child) => walk(child, visit))
}

const callsTheFence = (node: ts.Node): boolean => {
  let found = false
  walk(node, (inner) => {
    if (ts.isCallExpression(inner) && calledName(inner) === FENCE) found = true
  })
  return found
}

const parsed = (path: string, text: string): ts.SourceFile => ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)

/** The functions of a file that ask the fence themselves. */
function fencesOf(file: ts.SourceFile): Set<string> {
  const fences = new Set<string>()
  walk(file, (node) => {
    if (ts.isFunctionDeclaration(node) && node.name && callsTheFence(node)) fences.add(node.name.text)
  })
  return fences
}

/** Whether a call asks the fence: by its own name, through a function of this file, or through one it was handed. */
const asksTheFence = (call: ts.CallExpression, own: ReadonlySet<string>): boolean => {
  const name = calledName(call) ?? ''
  return name === FENCE || own.has(name) || (ts.isPropertyAccessExpression(call.expression) && HANDED.has(name))
}

/** The start calls of a file, each with whether it goes through the fence. */
function startsOf(path: string, text: string): { readonly call: string; readonly fenced: boolean }[] {
  const file = parsed(path, text)
  const own = fencesOf(file)
  const starts: { call: string; fenced: boolean }[] = []
  walk(file, (node) => {
    if (!ts.isCallExpression(node)) return
    const name = calledName(node)
    if (name === null || !STARTS.has(name)) return
    let fenced = false
    // inside a function handed to the fence: a call standing in its arguments themselves runs before any lease
    for (let at: ts.Node = node; at.parent; at = at.parent) {
      const handed = ts.isArrowFunction(at) || ts.isFunctionExpression(at)
      if (handed && ts.isCallExpression(at.parent) && asksTheFence(at.parent, own)) fenced = true
    }
    const { line } = file.getLineAndCharacterOfPosition(node.getStart())
    starts.push({ call: `${relative(SRC, path).split(sep).join('/')}:${line + 1} ${name}`, fenced })
  })
  return starts
}

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) sources(path, out)
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path)
  }
  return out
}

describe('a start on an engine', () => {
  it('goes through the start fence at every door', () => {
    const starts = sources(SRC).flatMap((path) => startsOf(path, readFileSync(path, 'utf8')))
    expect(starts.filter((start) => !start.fenced).map((start) => start.call)).toEqual([])
    // the eight doors of today: a list that comes back empty has lost its way, not found every door fenced
    expect(starts.length).toBeGreaterThanOrEqual(8)
  })

  it.each([...HANDED])('is given a fence that is one: %s of %s', (name, path) => {
    const file = join(SRC, path)
    expect([...fencesOf(parsed(file, readFileSync(file, 'utf8')))]).toContain(name)
  })

  it.each([
    ['a bare call', 'async function door() { await askToStart(d, v, c) }', false],
    ['a call through an adapter', 'const door = () => reached.adapter.setWorkflowActive(k, id, true)', false],
    ['a call beside the fence', 'async function door() { await startFenced(on, async () => done); await askToBurn(d, r, l) }', false],
    ['a call made before the fence is asked', 'const door = () => startFenced(on, keep(askToStart(d, v, c)))', false],
    ['a call inside the fence', 'const door = () => startFenced(on, async () => { const s = await askToStart(d, v, c); return s })', true],
    ['a call handed to a helper that asks the fence', 'function keep(ask) { return startFenced(on, ask) }\nconst door = () => keep(() => askToStart(d, v, c))', true],
    ['a call handed to a helper that does not', 'function keep(ask) { return ask() }\nconst door = () => keep(() => askToStart(d, v, c))', false],
    ['a call handed to a fence another file gave', 'const step = (kit) => kit.startAndKeep(now, () => askToStart(d, v, c))', true],
    ['a call handed to a function that only shares its name', 'function startAndKeep(now, ask) { return ask() }\nconst step = () => startAndKeep(now, () => askToStart(d, v, c))', false],
  ])('is told apart: %s', (_what, code, fenced) => {
    expect(startsOf(join(SRC, 'door.ts'), code).map((start) => start.fenced)).toEqual([fenced])
  })
})

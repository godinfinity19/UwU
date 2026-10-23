import { describe, expect, it } from 'vitest'

import { outlineOf, type OutlineEntry } from './outline'
import type { EngineWay, EngineWorkflowGraph, EngineWorkflowLink, EngineWorkflowStep } from './port'

const step = (id: string, extra: Partial<EngineWorkflowStep> = {}): EngineWorkflowStep => ({
  id,
  name: id,
  type: 'Code',
  starts: false,
  disabled: false,
  ...extra,
})
const next = (from: string, to: string, way: EngineWay | null = null, condition: string | null = null): EngineWorkflowLink => ({
  from,
  to,
  kind: 'next',
  way,
  condition,
})
const part = (from: string, to: string): EngineWorkflowLink => ({ from, to, kind: 'part', way: null, condition: null })
const graph = (steps: EngineWorkflowStep[], links: EngineWorkflowLink[]): EngineWorkflowGraph => ({ steps, links, truncated: false })

/** An outline as text: `1 a`, `→3`, `↺1`, and a fork as `[yes: …][no: …]` — easy to read in a failing test. */
function show(entries: readonly OutlineEntry[]): string[] {
  return entries.map((entry) => {
    if (entry.kind === 'step') return `${entry.number} ${entry.step.id}${entry.condition !== null ? ` ?${entry.condition}` : ''}`
    if (entry.kind === 'jump') return `${entry.back ? '↺' : '→'}${entry.to.number}`
    return entry.branches
      .map((b) => `[${b.way ? (b.way.kind === 'route' ? `route ${b.way.number}` : b.way.kind) : `#${b.position}`}: ${show(b.entries).join(', ')}]`)
      .join('')
  })
}

describe('outlineOf', () => {
  it('reads a straight workflow as one lane, numbered in order', () => {
    const outline = outlineOf(graph([step('t', { starts: true }), step('a'), step('b')], [next('t', 'a'), next('a', 'b')]))
    expect(outline.lanes.map(show)).toEqual([['1 t', '2 a', '3 b']])
    expect(outline.stepCount).toBe(3)
  })

  it('forks where a step has named ways out, and names a single named way too', () => {
    const outline = outlineOf(
      graph(
        [step('t', { starts: true }), step('if'), step('yes'), step('no'), step('only')],
        [next('t', 'if'), next('if', 'yes', { kind: 'yes' }), next('if', 'no', { kind: 'no' }), next('yes', 'only', { kind: 'error' })],
      ),
    )
    expect(outline.lanes.map(show)).toEqual([['1 t', '2 if', '[yes: 3 yes, [error: 4 only]][no: 5 no]']])
  })

  it('numbers unnamed ways by their place, and lists a step two branches share once — the second is a jump', () => {
    const outline = outlineOf(
      graph(
        [step('t', { starts: true }), step('a'), step('b'), step('merge')],
        [next('t', 'a'), next('t', 'b'), next('a', 'merge'), next('b', 'merge')],
      ),
    )
    expect(outline.lanes.map(show)).toEqual([['1 t', '[#1: 2 a, 3 merge][#2: 4 b, →3]']])
    expect(outline.stepCount).toBe(4)
  })

  it('marks a link back to a step on the same path as a loop', () => {
    const outline = outlineOf(
      graph(
        [step('t', { starts: true }), step('loop'), step('each'), step('done')],
        [next('t', 'loop'), next('loop', 'done', { kind: 'done' }), next('loop', 'each', { kind: 'each' }), next('each', 'loop')],
      ),
    )
    expect(outline.lanes.map(show)).toEqual([['1 t', '2 loop', '[done: 3 done][each: 4 each, ↺2]']])
  })

  it('lists the parts a step uses with it — nested parts too — and never as steps of their own', () => {
    const outline = outlineOf(
      graph(
        [step('chat', { starts: true }), step('agent'), step('model'), step('tool'), step('store'), step('embed')],
        [next('chat', 'agent'), part('model', 'agent'), part('tool', 'agent'), part('store', 'tool'), part('embed', 'store')],
      ),
    )
    const agent = outline.lanes[0]?.[1]
    expect(agent?.kind === 'step' && agent.parts.map((p) => p.id)).toEqual(['model', 'tool', 'store', 'embed'])
    expect(outline.stepCount).toBe(2)
  })

  it('opens a lane for every other start, then for steps nothing leads to, then for a cycle with no way in', () => {
    const outline = outlineOf(
      graph(
        [step('loose'), step('cron', { starts: true }), step('hook', { starts: true }), step('x'), step('y')],
        [next('cron', 'x'), next('hook', 'x'), next('x', 'y'), next('y', 'x')],
      ),
    )
    expect(outline.lanes.map(show)).toEqual([['1 cron', '2 x', '3 y', '↺2'], ['4 hook', '→2'], ['5 loose']])

    const cycle = outlineOf(graph([step('p'), step('q')], [next('p', 'q'), next('q', 'p')]))
    expect(cycle.lanes.map(show)).toEqual([['1 p', '2 q', '↺1']])
  })

  it('carries the condition on a link to the entry it leads to', () => {
    const outline = outlineOf(
      graph(
        [step('t', { starts: true }), step('router'), step('paid'), step('other')],
        [next('t', 'router'), next('router', 'paid', { kind: 'route', number: 1 }, 'Paid orders'), next('router', 'other', { kind: 'route', number: 2 }, '')],
      ),
    )
    expect(outline.lanes.map(show)).toEqual([['1 t', '2 router', '[route 1: 3 paid ?Paid orders][route 2: 4 other ?]']])
  })

  it('ignores links that name a step the graph does not have', () => {
    const outline = outlineOf(graph([step('t', { starts: true })], [next('t', 'ghost'), part('ghost', 't')]))
    expect(outline.lanes.map(show)).toEqual([['1 t']])
  })
})

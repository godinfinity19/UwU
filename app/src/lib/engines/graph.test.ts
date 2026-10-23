import { describe, expect, it } from 'vitest'

import { boundedGraph, clipLabel, humanize } from './graph'
import { MAX_GRAPH_STEPS, type EngineWorkflowLink, type EngineWorkflowStep } from './port'

const step = (id: string): EngineWorkflowStep => ({ id, name: `Step ${id}`, type: 'Code', starts: false, disabled: false })
const next = (from: string, to: string): EngineWorkflowLink => ({ from, to, kind: 'next', way: null, condition: null })

describe('boundedGraph', () => {
  it('keeps the first of a repeated id and the links whose two ends are kept, once each', () => {
    const graph = boundedGraph([step('a'), step('b'), { ...step('a'), name: 'impostor' }], [next('a', 'b'), next('a', 'b'), next('b', 'ghost')])
    expect(graph.steps.map((s) => s.name)).toEqual(['Step a', 'Step b'])
    expect(graph.links).toEqual([next('a', 'b')])
    expect(graph.truncated).toBe(false)
  })

  it('keeps at most MAX_GRAPH_STEPS steps, says so, and drops the links that reach past the cut', () => {
    const steps = Array.from({ length: MAX_GRAPH_STEPS + 5 }, (_, i) => step(String(i)))
    const links = steps.slice(1).map((s, i) => next(String(i), s.id))
    const graph = boundedGraph(steps, links)
    expect(graph.steps).toHaveLength(MAX_GRAPH_STEPS)
    expect(graph.truncated).toBe(true)
    expect(graph.links.every((l) => Number(l.to) < MAX_GRAPH_STEPS)).toBe(true)
  })

  it('bounds the links a few steps may carry, and says so', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ ...next('a', 'b'), way: { kind: 'route' as const, number: i + 1 } }))
    const graph = boundedGraph([step('a'), step('b')], many)
    expect(graph.links).toHaveLength(8)
    expect(graph.truncated).toBe(true)
  })
})

describe('labels', () => {
  it('clips a label to one line of at most 120 characters', () => {
    expect(clipLabel('  Get\n new   orders ')).toBe('Get new orders')
    expect(clipLabel('x'.repeat(130))).toBe(`${'x'.repeat(120)}…`)
  })

  it('puts an engine identifier into words, capitals where a person reads them', () => {
    expect(humanize('googleSheets')).toBe('Google Sheets')
    expect(humanize('google-sheets')).toBe('Google Sheets')
    expect(humanize('httpRequest')).toBe('HTTP Request')
    expect(humanize('ActionSendDataAPIKeyAuth')).toBe('Action Send Data API Key Auth')
    expect(humanize('emailReadImap')).toBe('Email Read IMAP')
    expect(humanize('')).toBe('')
  })
})

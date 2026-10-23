import { describe, expect, it } from 'vitest'

import { n8nGraph, n8nTypeLabel, _internal, type N8nNode } from './graph'

const node = (name: string, type: string, extra: Partial<N8nNode> = {}): N8nNode => ({ name, type, ...extra })
const to = (...names: string[]) => names.map((name) => ({ node: name }))

describe('n8nGraph', () => {
  it('turns nodes into steps — sticky notes are not steps — and ids are positions, not names', () => {
    const graph = n8nGraph(
      [
        node('Every morning', 'n8n-nodes-base.scheduleTrigger'),
        node('Note', 'n8n-nodes-base.stickyNote'),
        node('Get orders', 'n8n-nodes-base.googleSheets', { disabled: true }),
        node('HTTP Request', 'n8n-nodes-base.httpRequest'),
      ],
      { 'Every morning': { main: [to('Get orders')] }, 'Get orders': { main: [to('HTTP Request')] } },
    )
    expect(graph.steps).toEqual([
      { id: '0', name: 'Every morning', type: 'Schedule Trigger', starts: true, disabled: false },
      { id: '2', name: 'Get orders', type: 'Google Sheets', starts: false, disabled: true },
      { id: '3', name: 'HTTP Request', type: 'HTTP Request', starts: false, disabled: false },
    ])
    expect(graph.links).toEqual([
      { from: '0', to: '2', kind: 'next', way: null, condition: null },
      { from: '2', to: '3', kind: 'next', way: null, condition: null },
    ])
  })

  it('names an If’s two answers and the error output of a node that routes its errors', () => {
    const graph = n8nGraph(
      [
        node('Hook', 'n8n-nodes-base.webhook'),
        node('Paid?', 'n8n-nodes-base.if', { onError: 'continueErrorOutput' }),
        node('Invoice', 'n8n-nodes-base.gmail', { onError: 'continueErrorOutput' }),
        node('Remind', 'n8n-nodes-base.whatsApp'),
        node('Alert', 'n8n-nodes-base.slack'),
      ],
      {
        Hook: { main: [to('Paid?')] },
        'Paid?': { main: [to('Invoice'), to('Remind'), to('Alert')] },
        Invoice: { main: [[], to('Alert')] },
      },
    )
    const ways = graph.links.map((l) => [l.from, l.to, l.way])
    expect(ways).toEqual([
      ['0', '1', null],
      ['1', '2', { kind: 'yes' }],
      ['1', '3', { kind: 'no' }],
      ['1', '4', { kind: 'error' }],
      ['2', '4', { kind: 'error' }],
    ])
    expect(graph.steps[0]?.starts).toBe(true)
    expect(graph.steps[3]?.type).toBe('WhatsApp')
  })

  it('names a loop’s outputs, and numbers the outputs of a node whose settings decide them', () => {
    const graph = n8nGraph(
      [
        node('Loop', 'n8n-nodes-base.splitInBatches', { typeVersion: 3 }),
        node('Route', 'n8n-nodes-base.switch', { onError: 'continueErrorOutput' }),
        node('A', 'n8n-nodes-base.code'),
        node('B', 'n8n-nodes-base.code'),
      ],
      { Loop: { main: [to('A'), to('Route')] }, Route: { main: [to('A'), [], to('B')] } },
    )
    expect(graph.links.map((l) => l.way)).toEqual([{ kind: 'done' }, { kind: 'each' }, { kind: 'route', number: 1 }, { kind: 'route', number: 3 }])
  })

  it('attaches AI sub-nodes as parts of the node that uses them', () => {
    const graph = n8nGraph(
      [node('Chat', '@n8n/n8n-nodes-langchain.chatTrigger'), node('AI Agent', '@n8n/n8n-nodes-langchain.agent'), node('Model', '@n8n/n8n-nodes-langchain.lmChatOpenAi')],
      { Chat: { main: [to('AI Agent')] }, Model: { ai_languageModel: [to('AI Agent')] } },
    )
    expect(graph.links).toContainEqual({ from: '2', to: '1', kind: 'part', way: null, condition: null })
    expect(graph.steps[2]?.type).toBe('OpenAI Chat Model')
    expect(graph.steps[0]?.starts).toBe(true)
  })

  it('skips a repeated name, a connection from or to a node it does not have, and a null output', () => {
    const graph = n8nGraph([node('A', 'n8n-nodes-base.code'), node('A', 'n8n-nodes-base.set'), node('B', 'n8n-nodes-base.set')], {
      A: { main: [null, to('ghost', 'B')] },
      ghost: { main: [to('A')] },
    })
    expect(graph.steps.map((s) => [s.id, s.type])).toEqual([
      ['0', 'Code'],
      ['2', 'Edit Fields'],
    ])
    expect(graph.links).toEqual([{ from: '0', to: '2', kind: 'next', way: { kind: 'route', number: 2 }, condition: null }])
  })
})

describe('labels and starts', () => {
  it('reads a node type as n8n’s own name for it, or in words', () => {
    expect(n8nTypeLabel('n8n-nodes-base.splitInBatches')).toBe('Loop Over Items')
    expect(n8nTypeLabel('n8n-nodes-base.googleSheetsTrigger')).toBe('Google Sheets Trigger')
    expect(n8nTypeLabel('community-package.someNode')).toBe('Some Node')
  })

  it('knows a trigger by its name, and the few that start without one', () => {
    expect(_internal.startsWorkflow('n8n-nodes-base.formTrigger')).toBe(true)
    expect(_internal.startsWorkflow('n8n-nodes-base.webhook')).toBe(true)
    expect(_internal.startsWorkflow('n8n-nodes-base.emailReadImap')).toBe(true)
    expect(_internal.startsWorkflow('n8n-nodes-base.httpRequest')).toBe(false)
  })
})

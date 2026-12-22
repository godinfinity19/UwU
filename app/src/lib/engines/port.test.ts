import { describe, expect, it } from 'vitest'

import { isEngineWorkflowId, tookNothing, type EngineError } from './port'

describe('an engine workflow id from a browser', () => {
  it('accepts the shapes n8n and Make use', () => {
    for (const id of ['Xy12abCD34efGH56', '42', 'wf_1-a']) expect(isEngineWorkflowId(id), id).toBe(true)
  })

  it('refuses anything that could change the request path, and non-strings', () => {
    for (const id of ['', '../users', 'a/b', 'a?b', 'a b', '%2e%2e', 'x'.repeat(65), 42, null, undefined]) {
      expect(isEngineWorkflowId(id), JSON.stringify(id)).toBe(false)
    }
  })
})

describe('whether the engine certainly took nothing', () => {
  it.each<[EngineError, boolean]>([
    [{ kind: 'refused', reason: 'privateAddress' }, true],
    [{ kind: 'unauthorized' }, true],
    [{ kind: 'forbidden', detail: 'no scope' }, true],
    [{ kind: 'unsupported', feature: 'runs' }, true],
    [{ kind: 'elsewhere', zones: ['eu1.make.com'] }, true],
    [{ kind: 'rejected', status: 404, detail: 'not registered' }, true],
    [{ kind: 'rejected', status: 499, detail: '' }, true],
    // the engine may have begun before it failed, or answered something nobody could read
    [{ kind: 'rejected', status: 500, detail: '' }, false],
    [{ kind: 'unreachable', detail: 'timed out' }, false],
    [{ kind: 'malformed', detail: 'no run id' }, false],
  ])('%j: %s', (error, nothing) => {
    expect(tookNothing(error)).toBe(nothing)
  })
})

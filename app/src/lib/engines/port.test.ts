import { describe, expect, it } from 'vitest'

import { isEngineWorkflowId } from './port'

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

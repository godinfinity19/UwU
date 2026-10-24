import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { describe, expect, it } from 'vitest'

import { keepNamesWhole } from './keep-names-whole'

type Part = ReactElement<{ className?: string; children?: ReactNode }>

/** the parts as [kind, text] pairs: 'whole' for a name kept on one line, 'text' for the rest */
function partsOf(node: ReactNode): [string, string][] {
  if (typeof node === 'string') return [['text', node]]
  if (!Array.isArray(node)) throw new Error('expected a string or a list of parts')
  return (node as unknown[]).map((part) => {
    if (!isValidElement(part)) throw new Error('expected an element')
    const { className, children } = (part as Part).props
    return [className === 'whitespace-nowrap' ? 'whole' : 'text', String(children)]
  })
}

describe('keepNamesWhole', () => {
  it('keeps a hyphen-joined name on one line, in either language', () => {
    expect(partsOf(keepNamesWhole('Keys are encrypted with AES-256-GCM before they are stored.'))).toEqual([
      ['text', 'Keys are encrypted with '],
      ['whole', 'AES-256-GCM'],
      ['text', ' before they are stored.'],
    ])
    expect(partsOf(keepNamesWhole('تُشفَّر بـ AES-256-GCM قبل حفظها'))).toEqual([
      ['text', 'تُشفَّر بـ '],
      ['whole', 'AES-256-GCM'],
      ['text', ' قبل حفظها'],
    ])
  })

  it('leaves text without such a name as it is', () => {
    expect(keepNamesWhole('Every run reports its status to your panel.')).toBe('Every run reports its status to your panel.')
    expect(keepNamesWhole('a well-known word')).toBe('a well-known word')
  })
})

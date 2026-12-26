import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

/**
 * A form a person types into keeps the words after a refusal (ISSUES `BUG-76`).
 *
 * React empties a form once the function in its `action` has settled, whatever that function answered. So a form with
 * an `action` wears `keepTyped`, or is one of these, where no word of a person's stands in a field of its own.
 */
const NOTHING_TO_LOSE: Readonly<Record<string, string>> = {
  'app/(auth)/_components/AuthBits.tsx': 'a button to Google',
  'app/(dashboard)/platform/platform-tool.tsx': 'a button',
  'app/(dashboard)/platform/waiting-card.tsx': 'hidden fields and its buttons',
  'app/(dashboard)/platform/vault-waiting.tsx': 'hidden fields and its buttons',
  'app/(dashboard)/platform/erasure-tool.tsx': 'its one field is drawn from state, which a reset does not reach',
  'app/invite/[token]/page.tsx': 'a button',
}

const SRC = fileURLToPath(new URL('..', import.meta.url))

const pages = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? pages(path) : name.endsWith('.tsx') ? [path] : []
  })

/** The opening tag of every `<form>` in a module, its braces followed, since an action's arrow holds a `>`. */
function formTags(text: string): string[] {
  return [...text.matchAll(/<form\s/g)].map(({ index }) => {
    let depth = 0
    for (let at = index; at < text.length; at += 1) {
      if (text[at] === '{') depth += 1
      if (text[at] === '}') depth -= 1
      if (text[at] === '>' && depth === 0) return text.slice(index, at + 1)
    }
    return text.slice(index)
  })
}

describe('a form a person types into', () => {
  const emptied = pages(SRC).flatMap((path) =>
    formTags(readFileSync(path, 'utf8'))
      .filter((tag) => /\saction=/.test(tag) && !tag.includes('ref={keepTyped}'))
      .map(() => relative(SRC, path).split(sep).join('/')),
  )

  it('keeps what was typed after a refusal', () => {
    expect(emptied.sort()).toEqual(Object.keys(NOTHING_TO_LOSE).sort())
  })
})

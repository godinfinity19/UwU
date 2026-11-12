import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * A page never names a production address by constant (ADR-101).
 *
 * The same code runs as production and as the development environment, on
 * different hosts. A link written as `https://dashboard.uwumat9.com/signup`
 * sends a visitor of the development site to production without a word, and
 * the two look the same. Where a deployment's own pages live is asked of the
 * deployment (`lib/urls.ts`); the one file that spells production's addresses
 * is the one that states the site's identity to the web: canonical links, the
 * sitemap, `llms.txt`.
 *
 * Parsed with TypeScript rather than searched as text, so a comment never
 * counts. An e-mail address is not a link and is not matched.
 */

const SRC = fileURLToPath(new URL('..', import.meta.url))

const PRODUCTION_ADDRESS = /https?:\/\/(?:[a-z0-9-]+\.)*uwumat9\.com/i

/** The site's identity on the web (`SITE_ORIGIN`, `DASHBOARD_ORIGIN`). */
const IDENTITY = ['lib/seo/crawlers.ts']

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) sourceFiles(path, out)
    else if (/\.tsx?$/.test(name) && !name.includes('.test.')) out.push(path)
  }
  return out
}

/** Every piece of text the file holds as a value: string literals, the fixed parts of templates, JSX text. */
function textsOf(path: string): string[] {
  const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, kind)
  const texts: string[] = []
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    ) {
      texts.push(node.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return texts
}

describe('production addresses in the code', () => {
  it('are spelled only where the site states its identity', () => {
    const naming = sourceFiles(SRC)
      .filter((path) => textsOf(path).some((text) => PRODUCTION_ADDRESS.test(text)))
      .map((path) => relative(SRC, path).split(sep).join('/'))
      .sort()
    expect(naming).toEqual(IDENTITY)
  })

  it('reads a link and passes over an e-mail address and a bare host', () => {
    expect(PRODUCTION_ADDRESS.test('https://dashboard.uwumat9.com/signup')).toBe(true)
    expect(PRODUCTION_ADDRESS.test('http://UwUMat9.com')).toBe(true)
    expect(PRODUCTION_ADDRESS.test('Support@UwUMat9.com')).toBe(false)
    expect(PRODUCTION_ADDRESS.test('.uwumat9.com')).toBe(false)
    expect(PRODUCTION_ADDRESS.test('https://uwumat9.com.example.net')).toBe(true)
  })
})

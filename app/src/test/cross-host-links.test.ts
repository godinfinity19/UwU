import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

import { APEX_ALLOWED, SITE_PAGES } from '@/lib/site-paths'

/**
 * A link names a page its own host answers, or is left to the browser (ISSUES `BUG-99`).
 *
 * The router fetches a page before it opens it, and again when it is pressed. Asked of the wrong host the middleware
 * sends that fetch to the other one, which is another origin, and `connect-src 'self'` refuses it: an error in the
 * console of everyone who only looked at the page. The browser's own navigation follows the same redirect freely.
 *
 * Read from the source with TypeScript, so a comment never counts.
 */
const SRC = fileURLToPath(new URL('..', import.meta.url))

const pathOf = (file: string): string => relative(SRC, file).split(sep).join('/')

const modules = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return modules(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })

/** A string of the code, and the opening tag whose `href` it is when it is one. */
type Text = { readonly value: string; readonly link: ts.JsxOpeningLikeElement | null }

/** The tag a string is the `href` of, whether it is written `href="…"` or `href={'…'}`. */
function linkOf(node: ts.Node): ts.JsxOpeningLikeElement | null {
  const holder = ts.isJsxExpression(node.parent) ? node.parent.parent : node.parent
  if (!ts.isJsxAttribute(holder) || holder.name.getText() !== 'href') return null
  return holder.parent.parent
}

function textsOf(file: string): Text[] {
  const found: Text[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) found.push({ value: node.text, link: linkOf(node) })
    if (ts.isTemplateExpression(node)) found.push({ value: node.head.text, link: linkOf(node) })
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS))
  return found
}

/** The page an address names, without the place on it or what is asked of it. */
const pageOf = (address: string): string => address.split(/[?#]/)[0] ?? ''

/** Whether the browser opens the link itself: a plain anchor, or a button told its page is the other host's. */
const isLeftToTheBrowser = (link: ts.JsxOpeningLikeElement): boolean =>
  link.tagName.getText() === 'a' || link.attributes.properties.some((given) => ts.isJsxAttribute(given) && given.name.getText() === 'otherHost')

/** The public site's own modules, whose pages are the apex's, and the one list of them. */
const isOfTheSite = (path: string): boolean => /^app\/(\(site\)|_site)\//.test(path) || path === 'lib/site-paths.ts'

/** What the apex answers: the site, and an invitation, which either host opens. */
const isOnTheApex = (path: string): boolean => isOfTheSite(path) || path.startsWith('app/invite/')

const SOURCES = modules(SRC).map((file) => ({ path: pathOf(file), texts: textsOf(file) }))

describe('a link that crosses the two hosts', () => {
  const sitePages: ReadonlySet<string> = new Set(SITE_PAGES)

  it('is found where the dashboard names a public page', () => {
    const named = SOURCES.filter(({ path }) => !isOfTheSite(path)).flatMap(({ texts }) => texts.filter(({ value }) => sitePages.has(pageOf(value))))

    expect(named.length).toBeGreaterThan(0)
  })

  it('is opened by the browser when the dashboard names a public page', () => {
    const fetched = SOURCES.filter(({ path }) => !isOfTheSite(path)).flatMap(({ path, texts }) =>
      texts.filter(({ value, link }) => sitePages.has(pageOf(value)) && !(link && isLeftToTheBrowser(link))).map(({ value }) => `${path}: ${value}`),
    )

    expect(fetched).toEqual([])
  })

  it('names the host when a page of the apex leads to the dashboard', () => {
    const fetched = SOURCES.filter(({ path }) => isOnTheApex(path)).flatMap(({ path, texts }) =>
      texts
        .filter(({ value, link }) => link && !isLeftToTheBrowser(link) && value.startsWith('/') && !APEX_ALLOWED.has(pageOf(value)))
        .map(({ value }) => `${path}: ${value}`),
    )

    expect(fetched).toEqual([])
  })
})

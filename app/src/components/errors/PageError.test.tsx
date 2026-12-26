import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import AuthError from '@/app/(auth)/error'
import DashboardError from '@/app/(dashboard)/error'
import SiteError from '@/app/(site)/error'
import GlobalError from '@/app/global-error'
import { UploadProvider } from '@/components/uploads/upload-provider'
import { PrefsProvider } from '@/lib/prefs'
import type { Upload } from '@/lib/uploads/upload-model'

import { PageError } from './PageError'

const STALE = new UnrecognizedActionError('Server Action "abc" was not found on the server.')
const OTHER = new Error('the workspace could not be read')
const nothing = (): void => undefined

const inWords = (locale: 'en' | 'ar', page: React.ReactElement): string => renderToStaticMarkup(<PrefsProvider initialLocale={locale}>{page}</PrefsProvider>)

const BOUNDARIES = [
  ['the dashboard', DashboardError],
  ['sign-in', AuthError],
  ['the site', SiteError],
] as const

describe('a page that failed (BUG-125)', () => {
  it.each(BOUNDARIES)('%s: a page from an earlier build says it is opening again, and asks nothing of the person', (_, Page) => {
    const html = inWords('en', <Page error={STALE} reset={nothing} />)
    expect(html).toContain('Opening the new version')
    expect(html).not.toContain('<button')
  })

  it.each(BOUNDARIES)('%s: any other failure never claims an earlier version, and offers another try', (_, Page) => {
    const html = inWords('en', <Page error={OTHER} reset={nothing} />)
    expect(html).toContain('This page could not load')
    expect(html).not.toMatch(/earlier|new version/i)
    expect(html).toContain('Try again')
  })

  it('speaks the reader’s language', () => {
    expect(inWords('ar', <AuthError error={STALE} reset={nothing} />)).toContain('نفتح الإصدار الجديد')
    expect(inWords('ar', <AuthError error={OTHER} reset={nothing} />)).toContain('تعذّر تحميل هذه الصفحة')
  })

  it('stays and says why where a fresh page would lose something', () => {
    const html = inWords('en', <PageError error={STALE} reset={nothing} holdsWork />)
    expect(html).toContain('This page is from an earlier version')
    expect(html).toContain('Reload the page')
  })

  it('stays in the dashboard while the shell holds a video that is not whole at the server', () => {
    const half: Upload = { runId: 'run-1', name: 'talk.mp4', sizeBytes: 100, received: 40, state: 'sending', stop: null }
    const over = (upload: Upload): string => inWords('en', <UploadProvider initial={{ uploads: [upload], shown: null }}><DashboardError error={STALE} reset={nothing} /></UploadProvider>)
    expect(over(half)).toContain('Reload the page')
    expect(over({ ...half, received: 100, state: 'done' })).toContain('Opening the new version')
  })
})

describe('the last resort, over the whole page', () => {
  it('blames an earlier version only where that is the cause', () => {
    expect(renderToStaticMarkup(<GlobalError error={STALE} reset={nothing} />)).toContain('Opening the new version')
    const other = renderToStaticMarkup(<GlobalError error={OTHER} reset={nothing} />)
    expect(other).toContain('This page could not load')
    expect(other).not.toMatch(/earlier|update was deployed|new version/i)
  })
})

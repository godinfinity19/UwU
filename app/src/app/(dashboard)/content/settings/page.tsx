import type { Metadata } from 'next'

import { ContentSettingsForm } from './content-settings-form'

export const metadata: Metadata = { title: 'Content Settings' }

// The layout's snapshot is read per request; never cache this route.
export const dynamic = 'force-dynamic'

/**
 * Content Settings — a sub-page of /content, where the review policy belongs.
 *
 * It is deliberately NOT on /settings. That page holds infrastructure choices (AI
 * providers, timezone, daily caps); this one holds a single editorial decision
 * about the clips on the page above it, and a switch like that should be found
 * while looking at the thing it governs.
 *
 * No data fetching here: the form reads the current value out of the layout's one
 * snapshot (`view.data.settings`), so there is no second query and no chance of
 * this page disagreeing with the guard that reads the same row.
 */
export default function ContentSettingsPage() {
  return <ContentSettingsForm />
}

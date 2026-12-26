'use client'

import { PageError, type PageErrorProps } from '@/components/errors/PageError'
import { useUploads } from '@/components/uploads/upload-provider'
import { holdsUnsent } from '@/lib/uploads/upload-model'

/**
 * The dashboard's error boundary. A page's read throws on anything worse than an un-migrated table, so a broken query
 * is never mistaken for an empty workspace (§1 fail loudly); this is the friendly half. The shell around it stands, and
 * with it a video being sent or waiting to go on: a page from an earlier build does not open itself again over one.
 */
export default function DashboardError(props: PageErrorProps) {
  const { uploads } = useUploads()
  return <PageError {...props} holdsWork={holdsUnsent(uploads)} className="min-h-dvh" />
}

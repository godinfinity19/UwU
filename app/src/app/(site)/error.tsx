'use client'

import { PageError, type PageErrorProps } from '@/components/errors/PageError'

/** A public page that failed, in the visitor's language (ISSUES `BUG-125`). */
export default function SiteError(props: PageErrorProps) {
  return <PageError {...props} className="min-h-dvh" />
}

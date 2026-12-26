'use client'

import { PageError, type PageErrorProps } from '@/components/errors/PageError'

/** Sign-in, sign-up and recovery, where one failed: inside the same card, in the same language (ISSUES `BUG-125`). */
export default function AuthError(props: PageErrorProps) {
  return <PageError {...props} className="min-h-64" />
}

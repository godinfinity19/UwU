'use client'

import { useState } from 'react'

/**
 * An <img> that degrades to a fallback when the source fails to load — e.g. an R2
 * object the 10-day storage lifecycle already deleted (a presigned URL for a gone
 * key returns 404). Without this the browser paints a broken-image icon; with it
 * the card shows a clean placeholder instead. Client-only because onError is a DOM
 * event handler (server components can't attach one).
 */
export function CoverImage({
  src,
  alt,
  className,
  fallback,
}: {
  src: string | null | undefined
  alt: string
  className?: string
  fallback: React.ReactNode
}) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return <>{fallback}</>
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className={className} onError={() => setFailed(true)} />
  )
}

'use client'

import Image from 'next/image'
import { useFormState, useFormStatus } from 'react-dom'

import { Button } from '@/components/ui/Button'
import type { MetaPageChoice } from '@/lib/oauth/meta-pages'
import { cancelMetaSelection, chooseMetaPage, type SelectState } from './actions'

/**
 * Pick the Page this workspace publishes as.
 *
 * Every row states the two things the decision actually turns on: whether Meta
 * says this person may post to that Page, and which Instagram account rides along
 * with it. The second is the one people do not expect — under Path A (ADR-030)
 * Instagram publishes with the PAGE token, so choosing a Page chooses the
 * Instagram account too, and a Page with none leaves Instagram unconnected no
 * matter how good the Facebook side looks.
 */
export function MetaPagePicker({ pages }: { pages: MetaPageChoice[] }): JSX.Element {
  const [state, formAction] = useFormState<SelectState, FormData>(chooseMetaPage, null)

  if (pages.length === 0) {
    return (
      <section className="card p-6">
        <h2 className="text-lead font-semibold text-fg">No publishable Facebook Pages found</h2>
        <p className="mt-2 max-w-[60ch] text-sm leading-relaxed text-muted">
          Your Facebook account does not manage any Pages — and publishing requires a Facebook Page, not a personal
          profile. Create a Page or request Editor access on an existing Page, then sign in again.
        </p>
        <form action={cancelMetaSelection} className="mt-5">
          <Button type="submit" variant="outline">
            Back to Connections
          </Button>
        </form>
      </section>
    )
  }

  return (
    <div className="space-y-3">
      {state && !state.ok && (
        <p
          role="alert"
          className="rounded-xl border border-danger/40 bg-card2/60 px-4 py-3 text-sm leading-relaxed text-danger"
        >
          {state.message}
        </p>
      )}

      {pages.map((page) => (
        <form key={page.id} action={formAction} className="card flex items-center gap-4 p-4">
          <input type="hidden" name="pageId" value={page.id} />

          <Avatar src={page.avatarUrl} alt="" size={48} fallback={page.name} />

          <div className="min-w-0 flex-1">
            <p className="truncate text-card font-semibold text-fg">{page.name}</p>
            <p className="mt-0.5 truncate text-xs text-muted">
              {page.category ?? 'Page'} · <span className="ltr font-mono">{page.id}</span>
            </p>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              {page.instagram ? (
                <span className="inline-flex items-center gap-1.5 text-success">
                  <Avatar src={page.instagram.avatarUrl} alt="" size={16} fallback="ig" />
                  Instagram:{' '}
                  <span className="ltr font-medium">
                    {page.instagram.username ? `@${page.instagram.username}` : page.instagram.id}
                  </span>
                </span>
              ) : (
                <span className="text-muted">No professional Instagram account linked to this Page</span>
              )}

              {!page.canPublish && (
                <span className="text-warning">You do not have publishing permissions for this Page</span>
              )}
            </div>
          </div>

          <ChooseButton disabled={!page.canPublish} />
        </form>
      ))}

      <form action={cancelMetaSelection} className="pt-2">
        <Button type="submit" variant="ghost" size="sm">
          Cancel — do not connect a Page
        </Button>
      </form>
    </div>
  )
}

function ChooseButton({ disabled }: { disabled: boolean }): JSX.Element {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" variant="solid" size="sm" disabled={disabled || pending}>
      {pending ? 'Connecting…' : 'Select Page'}
    </Button>
  )
}

/**
 * Graph avatars come from `*.fbcdn.net` hosts that rotate, so they are rendered
 * unoptimized rather than added to `next.config` — and a missing one falls back
 * to initials instead of a broken frame, because these images expire.
 */
function Avatar({
  src,
  alt,
  size,
  fallback,
}: {
  src: string | null
  alt: string
  size: number
  fallback: string
}): JSX.Element {
  if (!src) {
    return (
      <span
        aria-hidden
        className="inline-flex shrink-0 items-center justify-center rounded-full bg-card2 text-xs font-semibold text-muted"
        style={{ width: size, height: size }}
      >
        {fallback.slice(0, 2)}
      </span>
    )
  }
  return (
    <Image
      src={src}
      alt={alt}
      width={size}
      height={size}
      unoptimized
      className="shrink-0 rounded-full object-cover"
    />
  )
}

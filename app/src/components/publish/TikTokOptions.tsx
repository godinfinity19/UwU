'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, Loader2 } from 'lucide-react'

import { cn } from '@/lib/utils'
import {
  PRIVACY_LABEL_AR,
  blockers,
  complianceLabelAr,
  declaration,
  defaultTikTokOptions,
  type TikTokCreatorInfo,
  type TikTokOptions,
} from '@/lib/publishing/tiktok-options'

/**
 * The publish controls TikTok requires before it will grant `video.publish`.
 *
 * ## Why this screen is not optional
 *
 * Without it the app is limited to `video.upload` — a draft dropped into the
 * creator's TikTok Inbox that they must finish by hand. Everything here is a
 * literal condition of App Review, which is why the rules live in
 * `lib/publishing/tiktok-options.ts` as pure functions: they are re-checkable on
 * the server and testable without rendering, and "the publish button was enabled
 * when it should not have been" is the exact thing a reviewer probes for.
 *
 * ## The one that surprises people
 *
 * **The audience selector opens with nothing chosen.** Not "Public", not the last
 * used value — nothing. TikTok requires the creator to make that choice actively
 * every time, and a default would fail review even though it is friendlier. The
 * publish button stays refused until they pick, and it says so.
 */
export function TikTokOptionsPanel({
  value,
  onChange,
  onReadyChange,
}: {
  value: TikTokOptions | null
  onChange: (next: TikTokOptions) => void
  /** Told whenever publishability changes, so the sheet can gate its own button. */
  onReadyChange?: (ready: boolean) => void
}): JSX.Element {
  const [info, setInfo] = useState<TikTokCreatorInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    fetch('/api/connections/tiktok/creator-info', { cache: 'no-store' })
      .then(async (r) => {
        const body = (await r.json()) as TikTokCreatorInfo & { error?: string }
        if (!alive) return
        if (!r.ok) {
          setError(body.error ?? 'Could not read TikTok settings.')
          return
        }
        setInfo(body)
        onChange(defaultTikTokOptions(body))
      })
      .catch(() => alive && setError('Could not reach TikTok.'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
    // Deliberately once per mount: the sheet remounts this when TikTok is
    // switched on, which is exactly when a fresh read is wanted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const problems = value ? blockers(value, info) : ['Loading…']

  useEffect(() => {
    onReadyChange?.(problems.length === 0)
  }, [problems.length, onReadyChange])

  if (loading) {
    return (
      <p className="flex items-center gap-2 px-1 py-3 text-sm text-muted">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        Reading your TikTok account settings…
      </p>
    )
  }

  if (error || !info || !value) {
    return (
      <p className="flex items-start gap-2 rounded-xl border border-danger/40 bg-card2/60 px-4 py-3 text-sm leading-relaxed text-danger">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        {error ?? 'Could not prepare TikTok options.'}
      </p>
    )
  }

  const set = (patch: Partial<TikTokOptions>) => onChange({ ...value, ...patch })
  const label = complianceLabelAr(value)
  const decl = declaration(value)

  return (
    <div className="space-y-5 rounded-card border border-border/60 bg-card2/40 p-4">
      {/* WHO is posting. A creator with more than one TikTok account must be able
          to see they are about to post as the right one. */}
      <div className="flex items-center gap-3">
        {info.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={info.avatarUrl}
            alt=""
            className="h-9 w-9 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span aria-hidden className="h-9 w-9 shrink-0 rounded-full bg-card2" />
        )}
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-fg">{info.nickname}</span>
          {info.username && (
            <span className="ltr block truncate text-xs text-muted">@{info.username}</span>
          )}
        </span>
      </div>

      {/* ── audience — no default, by requirement ───────────────────────────── */}
      <fieldset>
        <legend className="eyebrow mb-2">Who can watch this video</legend>
        <div className="flex flex-wrap gap-2">
          {info.privacyOptions.map((option) => (
            <button
              key={option}
              type="button"
              data-selected={value.privacy === option}
              onClick={() => set({ privacy: option })}
              className="chip min-h-11 px-4"
            >
              {PRIVACY_LABEL_AR[option]}
            </button>
          ))}
        </div>
        {value.privacy === null && (
          <p className="mt-2 text-xs text-muted">
            TikTok requires an explicit audience choice every time — there is no default.
          </p>
        )}
      </fieldset>

      {/* ── interaction — mirrors the creator's own account settings ────────── */}
      <fieldset>
        <legend className="eyebrow mb-2">Interactions</legend>
        <div className="space-y-2">
          <Check
            label="Allow comments"
            checked={value.allowComment}
            disabled={info.commentDisabled}
            disabledNote="Disabled in your TikTok account settings"
            onChange={(v) => set({ allowComment: v })}
          />
          <Check
            label="Allow Duet"
            checked={value.allowDuet}
            disabled={info.duetDisabled}
            disabledNote="Disabled in your TikTok account settings"
            onChange={(v) => set({ allowDuet: v })}
          />
          <Check
            label="Allow Stitch"
            checked={value.allowStitch}
            disabled={info.stitchDisabled}
            disabledNote="Disabled in your TikTok account settings"
            onChange={(v) => set({ allowStitch: v })}
          />
        </div>
      </fieldset>

      {/* ── commercial disclosure ───────────────────────────────────────────── */}
      <fieldset>
        <legend className="eyebrow mb-2">Commercial content disclosure</legend>
        <Check
          label="This video promotes goods or services"
          checked={value.disclose}
          onChange={(v) =>
            // Turning disclosure off must clear what it revealed, or a hidden
            // brandedContent would still ride along in the request.
            set(v ? { disclose: true } : { disclose: false, brandOrganic: false, brandedContent: false })
          }
        />

        {value.disclose && (
          <div className="mt-3 space-y-2 border-s-2 border-border/60 ps-4">
            <Check
              label="Your brand"
              hint="You are promoting yourself or your own business — labeled as “Promotional content”"
              checked={value.brandOrganic}
              onChange={(v) => set({ brandOrganic: v })}
            />
            <Check
              label="Branded content"
              hint="You are in a paid partnership with another brand — labeled as “Paid partnership”"
              checked={value.brandedContent}
              onChange={(v) => set({ brandedContent: v })}
            />
          </div>
        )}

        {label && (
          <p className="mt-3 rounded-xl border border-border/60 bg-card2/70 px-3 py-2 text-xs text-muted-strong">
            {label}
          </p>
        )}
      </fieldset>

      {/* ── why publishing is refused, if it is ─────────────────────────────── */}
      {problems.length > 0 && (
        <ul className="space-y-1.5">
          {problems.map((p) => (
            <li key={p} className="flex items-start gap-2 text-xs leading-relaxed text-warning">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {p}
            </li>
          ))}
        </ul>
      )}

      {/* ── the declaration — must be visible BEFORE posting ────────────────── */}
      <p className="text-xs leading-relaxed text-muted">
        {decl.textAr}{' '}
        {decl.links.map((l, i) => (
          <span key={l.href}>
            {i > 0 && ' · '}
            <a href={l.href} target="_blank" rel="noopener noreferrer" className="underline">
              {l.labelAr}
            </a>
          </span>
        ))}
      </p>
    </div>
  )
}

/** A checkbox that explains itself when it is disabled, instead of just greying. */
function Check({
  label,
  hint,
  checked,
  disabled,
  disabledNote,
  onChange,
}: {
  label: string
  hint?: string
  checked: boolean
  disabled?: boolean
  disabledNote?: string
  onChange: (v: boolean) => void
}): JSX.Element {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-start gap-2.5 text-sm',
        disabled && 'cursor-not-allowed opacity-60',
      )}
    >
      <input
        type="checkbox"
        checked={checked && !disabled}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
      />
      <span className="min-w-0">
        <span className="text-fg">{label}</span>
        {hint && <span className="mt-0.5 block text-xs leading-relaxed text-muted">{hint}</span>}
        {disabled && disabledNote && (
          <span className="mt-0.5 block text-xs leading-relaxed text-muted">{disabledNote}</span>
        )}
      </span>
    </label>
  )
}

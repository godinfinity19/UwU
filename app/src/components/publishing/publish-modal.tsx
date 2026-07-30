'use client'

import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { CalendarClock, Loader2, Send, X, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PlatformIcon } from '@/components/platforms/platform-icons'
import { PUBLISH_PLATFORMS } from '@/lib/publishing/targets'
import { publishClipToTargets } from '@/app/(dashboard)/pipeline/actions'
import type { DashboardClip } from '@/lib/data/clips'
import type { Platform } from '@/types/db'

/** One platform row's editable state inside the modal. */
type Row = { enabled: boolean; title: string; hashtags: string }

/** "#a #b" / "a, b" → ['a','b'] (strip leading '#', drop blanks). */
function parseHashtags(s: string): string[] {
  return s
    .split(/[\s,]+/)
    .map((t) => t.replace(/^#+/, '').trim())
    .filter(Boolean)
}

function Toggle({ on, disabled, onChange }: { on: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      dir="ltr"
      onClick={() => onChange(!on)}
      // 44px pressable shell around the 24px track: this is the primary control
      // of the publish flow, so the hit area meets the touch minimum while the
      // switch keeps its intended visual size.
      className="flex h-11 w-11 shrink-0 items-center justify-center disabled:cursor-not-allowed disabled:opacity-40"
    >
      {/* On = the info gradient with its glow; off = a quiet hairline track. */}
      <span
        className={cn(
          'relative h-6 w-11 rounded-full ring-1 ring-inset transition-colors',
          on ? 'bg-gradient-info shadow-glow ring-transparent' : 'bg-border/50 ring-border',
        )}
      >
        <span
          className={cn(
            'absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform',
            on && 'translate-x-5',
          )}
        />
      </span>
    </button>
  )
}

/**
 * The publish popup: one toggle per platform (connected = on by default,
 * disconnected = disabled with a link to connect), an inline per-platform
 * title + hashtags editor, and publish-now / schedule. Connection state is
 * fetched live from `/api/connections/status` so no props need threading.
 */
export function PublishModal({
  clipId,
  defaultTitle,
  defaultHashtags,
  open,
  onClose,
}: {
  clipId: string
  defaultTitle: string
  defaultHashtags: string[]
  open: boolean
  onClose: () => void
}) {
  const [rows, setRows] = useState<Record<string, Row>>({})
  const [connected, setConnected] = useState<Set<Platform> | null>(null)
  const [expanded, setExpanded] = useState<Platform | null>(null)
  const [mode, setMode] = useState<'now' | 'later'>('now')
  const [at, setAt] = useState('')
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [pending, start] = useTransition()

  // Seed the form + pull live connection status whenever the modal opens.
  useEffect(() => {
    if (!open) return
    const hash = defaultHashtags.map((h) => `#${h}`).join(' ')
    const base: Record<string, Row> = {}
    for (const p of PUBLISH_PLATFORMS) base[p.id] = { enabled: false, title: defaultTitle, hashtags: hash }
    setRows(base)
    setResult(null)
    setMode('now')
    setAt('')
    setExpanded(null)
    setConnected(null)

    fetch('/api/connections/status', { cache: 'no-store' })
      .then((r) => r.json())
      .then((b: { statuses?: Array<{ id: Platform; state: string }> }) => {
        const set = new Set<Platform>()
        for (const s of b.statuses ?? []) if (s.state === 'connected') set.add(s.id)
        setConnected(set)
        setRows((prev) => {
          const next = { ...prev }
          for (const p of PUBLISH_PLATFORMS) {
            const cur = next[p.id]
            if (cur && set.has(p.id)) next[p.id] = { ...cur, enabled: true }
          }
          return next
        })
      })
      .catch(() => setConnected(new Set()))
    // Seed once per open transition; the clip's defaults are stable while open, so
    // depending on them would only risk re-seeding (and discarding edits) on a
    // parent re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // ESC to close + body scroll lock.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open, onClose])

  if (!open) return null

  const anyEnabled = PUBLISH_PLATFORMS.some((p) => rows[p.id]?.enabled)

  const setRow = (id: Platform, patch: Partial<Row>) =>
    setRows((s) => {
      const cur = s[id]
      return cur ? { ...s, [id]: { ...cur, ...patch } } : s
    })

  const submit = () => {
    const targets = PUBLISH_PLATFORMS.flatMap((p) => {
      const r = rows[p.id]
      if (!r?.enabled) return []
      return [
        {
          platform: p.id,
          title: r.title.trim() || null,
          hashtags: parseHashtags(r.hashtags),
          scheduledAt: mode === 'later' && at ? new Date(at).toISOString() : null,
        },
      ]
    })
    if (!targets.length) return setResult({ ok: false, message: 'اختار منصة واحدة على الأقل.' })
    if (mode === 'later') {
      if (!at) return setResult({ ok: false, message: 'اختار ميعاد الجدولة.' })
      if (new Date(at).getTime() <= Date.now())
        return setResult({ ok: false, message: 'اختار ميعاد في المستقبل.' })
    }
    start(async () => {
      // `true`: this modal listed the target platforms, their titles/hashtags and
      // the schedule, and the owner pressed publish — that IS the human
      // confirmation `require_publish_confirmation` exists to require. See the
      // param's doc in the action.
      const res = await publishClipToTargets(clipId, targets, true)
      setResult(res)
      if (res?.ok) setTimeout(onClose, 1400)
    })
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal
      aria-labelledby="publish-modal-title"
    >
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />

      {/* A layer that opens OVER content: .overlay-glass is Vision UI's menu
          gradient and carries the overlay shadow, and .ring-gradient adds the
          system's glowing hairline — so no shadow or border utility belongs here. */}
      <div className="overlay-glass ring-gradient relative z-10 flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl sm:m-3 sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-border/50 p-6">
          <h3 id="publish-modal-title" className="font-display text-lg font-semibold text-fg">
            نشر المقطع
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 items-center justify-center rounded-full text-muted transition-colors hover:bg-brand/15 hover:text-brand"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-6">
          {PUBLISH_PLATFORMS.map((p) => {
            const row = rows[p.id]
            if (!row) return null
            const notConnected = connected != null && !connected.has(p.id)
            const isExpanded = expanded === p.id
            return (
              <div
                key={p.id}
                className="input-glass rounded-xl transition-colors hover:border-brand/50"
              >
                <div className="flex items-center gap-3 p-4">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full ring-1 ring-inset ring-white/25"
                    style={{ backgroundColor: p.brandColor }}
                  >
                    <PlatformIcon
                      platform={p.id}
                      className={cn('h-5 w-5', p.darkOnBrand ? 'text-black' : 'text-white')}
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-semibold text-fg">{p.labelAr}</p>
                    {notConnected && (
                      <Link
                        href="/connections"
                        className="text-sm text-brand transition-colors hover:text-brand-dark hover:underline"
                      >
                        اربط الأول
                      </Link>
                    )}
                  </div>
                  {row.enabled && (
                    <button
                      type="button"
                      onClick={() => setExpanded(isExpanded ? null : p.id)}
                      className="rounded-pill px-3 py-2 text-sm text-brand transition-colors hover:bg-brand/15"
                    >
                      {isExpanded ? 'إخفاء' : 'تعديل'}
                    </button>
                  )}
                  <Toggle
                    on={row.enabled}
                    disabled={notConnected}
                    onChange={(v) => setRow(p.id, { enabled: v })}
                  />
                </div>

                {row.enabled && isExpanded && (
                  <div className="space-y-4 border-t border-border/50 p-4">
                    <div>
                      <label className="label-base">العنوان على {p.labelAr}</label>
                      <input
                        value={row.title}
                        onChange={(e) => setRow(p.id, { title: e.target.value })}
                        placeholder="عنوان المقطع"
                        className="input-base w-full"
                      />
                    </div>
                    <div>
                      <label className="label-base">الهاشتاجات</label>
                      <input
                        value={row.hashtags}
                        onChange={(e) => setRow(p.id, { hashtags: e.target.value })}
                        placeholder="#reels #viral"
                        dir="ltr"
                        className="input-base ltr w-full"
                      />
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>

        <div className="space-y-4 border-t border-border/50 p-6">
          {/* Segmented control = .chip cells; the selected one takes the info-blue
              gradient fill (driven by data-selected). */}
          <div className="flex gap-3">
            {(['now', 'later'] as const).map((m) => (
              <button
                key={m}
                type="button"
                data-selected={mode === m}
                onClick={() => setMode(m)}
                className={cn(
                  'chip inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 py-3',
                  mode === m && 'shadow-glow',
                )}
              >
                {m === 'now' ? <Zap className="h-3.5 w-3.5" /> : <CalendarClock className="h-3.5 w-3.5" />}
                {m === 'now' ? 'انشر دلوقتي' : 'جدول'}
              </button>
            ))}
          </div>

          {mode === 'later' && (
            <input
              type="datetime-local"
              value={at}
              onChange={(e) => setAt(e.target.value)}
              className="input-base ltr w-full"
            />
          )}

          {result && (
            <p className={cn('text-sm', result.ok ? 'text-success' : 'text-danger')}>
              {result.message}
            </p>
          )}

          <button
            type="button"
            disabled={pending || !anyEnabled}
            onClick={submit}
            className="btn-pop flex min-h-[44px] w-full items-center justify-center gap-2 px-6 py-3 text-base"
          >
            {pending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : mode === 'later' ? (
              <CalendarClock className="h-4 w-4" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            {mode === 'later' ? 'جدولة' : 'نشر'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** The «نشر» button that opens the publish modal for a clip. */
export function PublishLauncher({ clip }: { clip: DashboardClip }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-pop inline-flex min-h-[44px] items-center justify-center gap-1.5 px-5 py-3 text-sm"
      >
        <Send className="h-4 w-4" /> نشر
      </button>
      <PublishModal
        clipId={clip.id}
        defaultTitle={(clip.caption || clip.title || '').trim()}
        defaultHashtags={clip.hashtags ?? []}
        open={open}
        onClose={() => setOpen(false)}
      />
    </>
  )
}

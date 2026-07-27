'use client'

/**
 * The Appearance control: a trigger tile (in the sidebar) that opens a floating
 * panel to tune the whole app's look live —
 *   • Glass transparency — a persisted preference kept from the earlier glass
 *     era; Vision UI's chrome (ADR-035) blurs at fixed alphas, so the slider
 *     only stores the value it always did.
 *   • Background — the default "space" cover gradient / a custom picture from
 *     the device / a flat color. Uploads are downscaled + recompressed in the
 *     browser so they fit in localStorage and stay light.
 * All changes are instant and persisted via the AppearanceContext.
 */

import { useRef, useState } from 'react'
import { ImageIcon, RotateCcw, Sliders, SquareDashed, Upload, Wand2, X } from 'lucide-react'
import {
  GLASS_MAX,
  GLASS_MIN,
  useAppearance,
  type BgMode,
} from '@/components/appearance/appearance-context'
import { cn } from '@/lib/utils'

/** Downscale a File to a JPEG data: URL small enough for localStorage. */
async function fileToScaledDataUrl(file: File, maxWidth = 1920, quality = 0.72): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxWidth / bitmap.width)
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas 2d unavailable')
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', quality)
}

const BG_OPTIONS: { mode: BgMode; label: string; icon: typeof Wand2 }[] = [
  { mode: 'pillar', label: 'المحيط', icon: Wand2 },
  { mode: 'image', label: 'صورة', icon: ImageIcon },
  { mode: 'solid', label: 'سادة', icon: SquareDashed },
]

export function AppearancePanel(): JSX.Element {
  const { glass, bgMode, bgImage, setGlass, setBgMode, setBgImage, reset } = useAppearance()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const glassPct = Math.round((glass / GLASS_MAX) * 100)

  const onPickFile = async (file: File | undefined): Promise<void> => {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      const dataUrl = await fileToScaledDataUrl(file)
      // ~1.37MB data URL ≈ 1MB image; keep well under the ~5MB localStorage cap.
      if (dataUrl.length > 3_500_000) {
        setError('الصورة كبيرة جدًا — جرّب صورة أصغر.')
      } else {
        setBgImage(dataUrl)
        setBgMode('image')
      }
    } catch {
      setError('تعذّر قراءة الصورة.')
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="hover-lift flex w-full items-center justify-center gap-2 rounded-pill bg-card2 px-3 py-2 text-xs font-semibold text-muted ring-1 ring-inset ring-border/50 hover:text-fg"
      >
        <Sliders className="h-3.5 w-3.5" />
        المظهر
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
          <button
            type="button"
            aria-label="إغلاق"
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setOpen(false)}
          />
          {/* Opens OVER content → overlay-glass: the `menu` gradient plus the
              deep overlay shadow Vision UI reserves for floating layers. */}
          <div className="overlay-glass relative m-3 w-full max-w-sm rounded-card p-6">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-base font-semibold text-fg">
                <Sliders className="h-4 w-4 text-brand-dark" />
                المظهر
              </h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex h-11 w-11 items-center justify-center rounded-md text-muted transition-colors hover:bg-card2 hover:text-fg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Glass transparency */}
            <div className="mb-6">
              <div className="mb-2 flex items-center justify-between">
                <label htmlFor="glass" className="text-sm font-medium text-fg">
                  شفافية الزجاج
                </label>
                <span className="tnum text-xs text-muted">{glassPct}%</span>
              </div>
              <input
                id="glass"
                type="range"
                min={GLASS_MIN}
                max={GLASS_MAX}
                step={0.02}
                value={glass}
                onChange={(e) => setGlass(Number(e.target.value))}
                className="w-full accent-[rgb(var(--brand))]"
              />
              <div className="mt-1 flex justify-between text-2xs text-muted">
                <span>أوضح (زجاج أكثر)</span>
                <span>أشفّ</span>
              </div>
            </div>

            {/* Background mode */}
            <div className="mb-5">
              <p className="mb-2 text-sm font-medium text-fg">الخلفية</p>
              <div className="grid grid-cols-3 gap-2">
                {BG_OPTIONS.map(({ mode, label, icon: Icon }) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setBgMode(mode)}
                    aria-pressed={bgMode === mode}
                    className={cn(
                      'flex flex-col items-center gap-1.5 rounded-md border px-2 py-3 text-xs font-semibold transition-colors',
                      bgMode === mode
                        ? 'bg-gradient-info border-transparent text-white shadow-glow'
                        : 'border-border/60 bg-card2 text-muted hover:text-fg',
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Custom image */}
            <div className="mb-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void onPickFile(e.target.files?.[0])}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
                className="btn-info flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5 text-sm disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                {busy ? 'جارٍ المعالجة…' : 'ارفع صورة من جهازك'}
              </button>
              {bgImage && (
                <button
                  type="button"
                  onClick={() => setBgImage(null)}
                  className="mt-2 w-full text-center text-xs text-muted transition-colors hover:text-fg"
                >
                  إزالة الصورة المخصّصة (رجوع للرخام الافتراضي)
                </button>
              )}
              {error && <p className="mt-2 text-xs text-danger">{error}</p>}
            </div>

            <button
              type="button"
              onClick={reset}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-pill px-3 py-2 text-xs font-medium text-muted transition-colors hover:text-fg"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              استعادة الافتراضي
            </button>
          </div>
        </div>
      )}
    </>
  )
}

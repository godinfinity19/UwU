import { cn } from '@/lib/utils'

type ScreenTone = 'indigo' | 'violet' | 'sky'

/**
 * Screen fills — gradients are the point of this system, so each tone is one of
 * Vision UI's accent ramps bleeding into the darkest cover stop. Every ramp
 * lands dark at the far corner, which is what keeps the white player UI painted
 * on top legible in BOTH themes.
 */
const SCREEN_FILL: Record<ScreenTone, string> = {
  indigo: 'bg-gradient-to-br from-brand via-brand-violet to-ink-50',
  violet: 'bg-gradient-to-br from-brand-violet via-brand-sky to-ink-50',
  sky: 'bg-gradient-to-br from-brand-dark via-brand to-ink-50',
}

/**
 * One stylized 9:16 reel screen with fake player UI (progress, play, caption).
 * These frames ARE this app's product photography, so they carry `.shadow-product`
 * on top of the card material.
 */
function ReelFrame({ tone }: { tone: ScreenTone }) {
  return (
    <div className="card card-static shadow-product flex h-full w-full flex-col p-1.5">
      <div className={cn('relative flex-1 overflow-hidden rounded-lg', SCREEN_FILL[tone])}>
        {/* Story-style progress segments */}
        <div className="absolute inset-x-2 top-2 flex gap-1">
          <span className="h-0.5 flex-1 rounded-full bg-white/80" />
          <span className="h-0.5 flex-1 rounded-full bg-white/30" />
          <span className="h-0.5 flex-1 rounded-full bg-white/30" />
        </div>
        {/* Play button — physical positioning: media controls read LTR even in RTL UIs */}
        <span className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/25 ring-1 ring-white/40">
          <span className="relative left-[1px] block h-0 w-0 border-y-[5px] border-l-[8px] border-y-transparent border-l-white" />
        </span>
        {/* Caption skeleton */}
        <div className="absolute inset-x-2 bottom-2 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="h-4 w-4 rounded-full bg-white/50" />
            <span className="h-1.5 w-10 rounded-full bg-white/50" />
          </div>
          <span className="block h-1.5 w-3/4 rounded-full bg-white/35" />
          <span className="block h-1.5 w-1/2 rounded-full bg-white/25" />
        </div>
      </div>
    </div>
  )
}

/**
 * Pure-CSS "product visual" for the hero: three floating 9:16 reel frames
 * with reaction chips. No images (strict CSP) — everything is divs + tokens.
 * Rotation lives on a wrapper because animate-float drives `translate`,
 * keeping both transforms independent.
 */
export function ReelsMosaic({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('relative items-end justify-center gap-3 pt-4', className)}>
      <div className="w-24 -rotate-[8deg]">
        <div className="animate-float-slow [animation-delay:1.4s]">
          <div className="aspect-[9/16]">
            <ReelFrame tone="violet" />
          </div>
        </div>
      </div>
      <div className="z-10 -mb-1 w-32">
        <div className="animate-float">
          <div className="aspect-[9/16]">
            <ReelFrame tone="indigo" />
          </div>
        </div>
      </div>
      <div className="w-24 rotate-[8deg]">
        <div className="animate-float-slow [animation-delay:2.8s]">
          <div className="aspect-[9/16]">
            <ReelFrame tone="sky" />
          </div>
        </div>
      </div>
      {/* Floating reaction chips — `.overlay-glass` is the material for anything
          that floats above content, so the pills match every menu and toast. */}
      <span className="overlay-glass rounded-pill absolute -top-2 start-2 animate-float-slow px-2.5 py-1 text-2xs font-bold text-fg [animation-delay:0.6s]">
        ❤️ 12.4K
      </span>
      <span className="overlay-glass rounded-pill absolute bottom-8 -end-1 animate-float px-2.5 py-1 text-2xs font-bold text-fg [animation-delay:2s]">
        ▶ 38K مشاهدة
      </span>
    </div>
  )
}

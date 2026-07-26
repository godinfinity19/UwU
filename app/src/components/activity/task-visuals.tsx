import type { ReactElement } from 'react'
import { Clapperboard, Search, Sparkles, Upload } from 'lucide-react'
import { PlatformIcon } from '@/components/platforms/platform-icons'
import { PLATFORM_REGISTRY } from '@/lib/platforms/registry'
import type { TaskKind } from '@/lib/pipeline-status/types'
import type { Platform } from '@/types/db'

/**
 * How each task kind reads and looks. Since the n8n workflows were consolidated
 * into one, `kind` (not the workflow name) is the only thing that distinguishes
 * a publish from a clip job — so every label/icon here keys off it.
 */

/** `Platform` is a subset of `PlatformId`, so the registry indexes directly. */
export function platformLabel(platform: Platform): string {
  return PLATFORM_REGISTRY[platform].labelAr
}

/** A publish shows the destination's brand mark; everything else its own glyph. */
export function TaskIcon({
  kind,
  platform,
  className,
}: {
  kind: TaskKind
  platform: Platform | null
  className?: string
}): ReactElement {
  if (kind === 'publish' && platform) return <PlatformIcon platform={platform} className={className} />
  switch (kind) {
    case 'reels':
      return <Clapperboard className={className} />
    case 'resolver':
      return <Search className={className} />
    case 'publish':
      return <Upload className={className} />
    default:
      return <Sparkles className={className} />
  }
}

export type TaskDescriptor = {
  kind: TaskKind
  platform: Platform | null
  workflowLabel: string
}

/** The headline of a card or feed row, e.g. "نشر على تيك توك". */
export function taskTitle(task: TaskDescriptor): string {
  switch (task.kind) {
    case 'publish':
      return task.platform ? `نشر على ${platformLabel(task.platform)}` : 'نشر المقطع'
    case 'reels':
      return 'استخراج المقاطع'
    case 'resolver':
      return 'البحث عن أحدث فيديو'
    default:
      return task.workflowLabel
  }
}

/**
 * Tailwind classes for the kind chip. There is only ONE accent, so a task that
 * acts on content wears the quiet Action Blue wash and everything else stays
 * neutral — the icon, not a colour, says which kind it is.
 */
export function kindAccent(kind: TaskKind): string {
  switch (kind) {
    case 'publish':
      return 'bg-brand-soft text-brand'
    case 'reels':
      return 'bg-brand-soft text-brand'
    case 'resolver':
      return 'bg-card2 text-muted'
    default:
      return 'bg-card2 text-muted'
  }
}

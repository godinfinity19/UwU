'use client';

import { useT } from '@/lib/prefs';
import type { StoryOptions } from '@/lib/publishing/options/types';
import { Icon } from '@/components/ui/Icon';
import { platformInkOf, platformNameOf } from '@/components/ui/PlatformLogo';

import { SwitchField } from './fields';

/**
 * ── What one account's story asks (StoryX, ADR-141) ──────────────────────────
 *
 * A story takes no caption, no cover and no link on either platform, so its panel is short: what a story is, the one
 * choice both APIs take (whether it says it was made with AI), and, on a Facebook Page, Meta's "share as a Reel" said
 * plainly where the owner asked for it. Meta's API has no field for that switch, so it is never drawn as a control.
 */

/** Meta's own switch, which its API does not offer: said plainly, never drawn as a control that does nothing. */
export function StoryReelNote() {
  const t = useT();
  return (
    <p className="flex items-start gap-2 rounded-in border border-dashed border-ink-200 px-3.5 py-3 text-xs leading-relaxed text-ink-600">
      <Icon name="lock" size={12} className="mt-[2px] shrink-0" />
      <span>
        <span className="font-semibold text-ink-700">{t('runsetup.story.reel')}: </span>
        {t('runsetup.story.reel.why')}
      </span>
    </p>
  );
}

export function StoryPanel({ platform, options, onChange }: { platform: 'facebook' | 'instagram'; options: StoryOptions; onChange: (next: StoryOptions) => void }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-4">
      <p className="sheet-note flex items-start gap-2 px-3.5 py-3 text-body text-ink-700">
        <Icon name="info" size={14} className="mt-[3px] shrink-0 text-ink-500" />
        {t('pub.story.note')}
      </p>
      <SwitchField
        label={t('pub.f.aiLabel')}
        hint={t('pub.f.aiLabelHint', { platform: platformNameOf(platform) })}
        checked={options.aiLabel}
        onChange={(aiLabel) => onChange({ ...options, aiLabel })}
        onColor={platformInkOf(platform)}
      />
      {platform === 'facebook' ? <StoryReelNote /> : null}
    </div>
  );
}

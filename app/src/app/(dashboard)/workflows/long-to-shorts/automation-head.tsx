'use client';

import type { SourceChoice } from '@/lib/automation/automations';
import { cn } from '@/lib/cn';
import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import { PLATFORM_REGISTRY } from '@/lib/publishing/platforms';
import { useSteadyId } from '@/lib/steady-id';
import type { AutomationStanding } from '@/lib/templates/content-repost/automatic';
import { isolate } from '@/lib/text';
import { Button } from '@/components/ui/Button';
import { ChannelIdentity } from '@/components/ui/ChannelIdentity';
import { Icon } from '@/components/ui/Icon';
import { StatusPill, type Tone } from '@/components/ui/Pill';
import { PlatformLogo } from '@/components/ui/PlatformLogo';
import { AutomationSoonBadge } from '@/components/ui/SoonBadge';
import { Switch } from '@/components/ui/Switch';

const PILL: Record<AutomationStanding, { readonly tone: Tone; readonly words: MessageKey }> = {
  on: { tone: 'ok', words: 'auto.fsx.on' },
  paused: { tone: 'warn', words: 'auto.paused' },
  off: { tone: 'muted', words: 'auto.fsx.off' },
  locked: { tone: 'muted', words: 'auto.fsx.off' },
};

/** The source row's box, the same whether it opens the settings window or is locked. */
const SOURCE_BOX = 'flex h-12 w-full items-center gap-3 rounded-in bg-white px-3.5 text-start ring-1 ring-ink-150';

/**
 * What both automations show above their settings window: the switch with its state, the channel watched, and the
 * words about where things stand. Whether the automatic way is open is `standing`'s to say (`automationStanding`):
 * while it is shut, one that is off is locked, and one already on reads as paused and can still be turned off.
 */
export function AutomationHead({
  label,
  standing,
  busy,
  sources,
  channel,
  problem,
  onToggle,
  onOpen,
  onChannelVideos,
}: {
  label: string;
  standing: AutomationStanding;
  busy: boolean;
  /** how many channels are connected */
  sources: number;
  channel: SourceChoice | null;
  problem: MessageKey | null;
  onToggle: (next: boolean) => void;
  /** opens the window where the channel is chosen */
  onOpen: () => void;
  onChannelVideos?: () => void;
}) {
  const t = useT();
  const sourceLabelId = useSteadyId();
  const locked = standing === 'locked';

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sub font-semibold text-ink-900">{label}</span>
        <div className="flex items-center gap-2.5">
          <StatusPill tone={PILL[standing].tone}>{t(PILL[standing].words)}</StatusPill>
          <Switch
            checked={standing === 'on' || standing === 'paused'}
            onCheckedChange={onToggle}
            disabled={busy || locked || (standing === 'off' && sources === 0)}
            aria-label={label}
          />
        </div>
      </div>
      <div>
        <span id={sourceLabelId} className="mb-2 block text-card font-semibold text-ink-900">
          {t('auto.fsx.source')}
        </span>
        {locked ? (
          <div role="group" aria-disabled="true" aria-labelledby={sourceLabelId} className={SOURCE_BOX}>
            {channel ? (
              <ChannelIdentity channel={channel} size="sm" linked={false} className="flex-1" />
            ) : (
              <>
                <PlatformLogo id="youtube" box="size-8 shrink-0 rounded-full ring-1 ring-ink-150" />
                <span className="min-w-0 flex-1 truncate text-body text-ink-600">{PLATFORM_REGISTRY.youtube.name}</span>
              </>
            )}
            <AutomationSoonBadge />
          </div>
        ) : (
          // the channel as the band drew it, a control: it opens the window where the channel is chosen
          <button
            type="button"
            data-automation-source
            onClick={onOpen}
            disabled={sources === 0}
            className={cn(SOURCE_BOX, 'transition-[box-shadow] duration-150 ease-brand hover:ring-ink-200 disabled:cursor-not-allowed')}
          >
            {channel ? (
              // the channel as YouTube shows it; not a link here, since the button opens the settings window
              <ChannelIdentity channel={channel} size="sm" linked={false} className="flex-1" />
            ) : (
              <>
                <PlatformLogo id="youtube" box="size-8 shrink-0 rounded-full ring-1 ring-ink-150" />
                <span className="min-w-0 flex-1 truncate text-body text-ink-600">
                  {sources === 0 ? t('auto.fsx.source.none') : t('auto.fsx.source.pick')}
                </span>
              </>
            )}
            <AutomationSoonBadge />
            <Icon name="settings" size={15} className="shrink-0 text-ink-500" />
            <span className="sr-only">{t('auto.fsx.settings')}</span>
          </button>
        )}
        {channel && onChannelVideos ? (
          <Button variant="ghost" size="sm" icon="play" className="mt-2" onClick={onChannelVideos}>
            {t('auto.fsx.channelVideos')}
          </Button>
        ) : null}
      </div>
      {problem ? <Note words={t(problem)} tone="bad" /> : null}
      {standing === 'on' && channel ? <Note words={t('auto.fsx.watching', { channel: isolate(channel.name) })} /> : null}
      {standing === 'paused' ? <Note words={t('auto.why.ownerFile')} /> : null}
    </>
  );
}

/** What the controls show when their read was refused or never came back: the words, and another try. */
export function ReadFailed({ words, onRetry }: { words: string; onRetry: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-col items-start gap-2">
      <Note words={words} tone="bad" />
      <Button size="sm" variant="outline" onClick={onRetry}>
        {t('action.retry')}
      </Button>
    </div>
  );
}

export function Note({ words, tone = 'quiet' }: { words: string; tone?: 'quiet' | 'bad' }) {
  return (
    <p role={tone === 'bad' ? 'alert' : undefined} className={tone === 'bad' ? 'text-xs leading-relaxed text-critical-ink' : 'flex items-start gap-2 text-xs leading-relaxed text-ink-600'}>
      {tone === 'quiet' ? <Icon name="info" size={13} className="mt-[2px] shrink-0" /> : null}
      {words}
    </p>
  );
}

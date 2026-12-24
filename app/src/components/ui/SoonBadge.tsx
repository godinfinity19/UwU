'use client';

import { cn } from '@/lib/cn';
import { stateOf, type RegistryItemId } from '@/lib/engines/registry';
import { useT } from '@/lib/prefs';
import { platformState, type SocialPlatformId } from '@/lib/publishing/platforms';
import { templateState, type TemplateId } from '@/lib/templates/catalog';
import { doorState, type DoorId } from '@/lib/templates/content-repost/doors';
import { useDoorOpen } from '@/lib/templates/content-repost/open-doors';
import { processingOptionState, type ProcessingOptionId } from '@/lib/templates/content-repost/options';
import { Icon } from '@/components/ui/Icon';

/**
 * The "Soon" mark (ADR-058) — for engines and control-plane surfaces that are not built.
 *
 * Both components take a registry id, never a state. A call site cannot decide
 * that something is coming; it can only ask `lib/engines/registry`, which is
 * checked against the tree by its own test. That is what keeps the landing page
 * and the dashboard from ever disagreeing about the same engine.
 *
 * One look for "not built" everywhere: the `planned` treatment of
 * `components/ui/Capability.tsx` — a dashed hairline on wash, with a glyph and a
 * word, so the state is never carried by colour alone.
 */
const SOON_LOOK = 'border-dashed border-ink-300 bg-ink-50 text-ink-600';

/** The badge on its own. Renders nothing for a built item — built needs no label. */
export function SoonBadge({ id, className }: { id: RegistryItemId; className?: string }) {
  if (stateOf(id) === 'built') return null;
  return <SoonMark className={className} />;
}

/** The same badge for a catalogue template: `lib/templates/catalog` answers, the call site cannot. */
export function TemplateSoonBadge({ id, className }: { id: TemplateId; className?: string }) {
  if (templateState(id) === 'built') return null;
  return <SoonMark className={className} />;
}

/** The same badge for a platform clips are published to: `lib/publishing/platforms` answers. */
export function PlatformSoonBadge({ id, className }: { id: SocialPlatformId; className?: string }) {
  if (platformState(id) === 'built') return null;
  return <SoonMark className={className} />;
}

/** The same badge for a choice of how a run is made: `content-repost/options` answers. */
export function OptionSoonBadge({ id, className }: { id: ProcessingOptionId; className?: string }) {
  if (processingOptionState(id) === 'built') return null;
  return <SoonMark className={className} />;
}

/** The same badge for a way a YouTube video's own file reaches its run: `content-repost/open-doors` answers. */
export function DoorSoonBadge({ id, className }: { id: DoorId; className?: string }) {
  const isOpen = useDoorOpen();
  if (isOpen(id)) return null;
  return <SoonMark className={className} />;
}

/**
 * The same badge for videos that come in by themselves: the registry alone answers, since a workspace that tries the
 * automatic way picks each video by hand (`automationStanding` reads the same).
 */
export function AutomationSoonBadge({ className }: { className?: string }) {
  if (doorState('automatic') === 'built') return null;
  return <SoonMark className={className} />;
}

function SoonMark({ className }: { className?: string }) {
  const t = useT();
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-[5px] rounded-full border px-2.5 py-[3px] font-mono text-mono-sm uppercase ltr:tracking-wide',
        SOON_LOOK,
        className,
      )}
    >
      <Icon name="lock" size={10} strokeWidth={2} />
      {t('cap.soon')}
    </span>
  );
}

/**
 * A named item in a list of engines or surfaces. Built: a plain chip. Soon: the
 * same chip in the not-built look, with the word spelled out — so a row such as
 * "n8n · Make · Zapier" reads its own state without a legend.
 */
export function BuildChip({
  id,
  name,
  onInk = false,
}: {
  id: RegistryItemId;
  name: string;
  /** a built chip sitting on an ink surface; a soon chip keeps its one look */
  onInk?: boolean;
}) {
  const t = useT();
  const soon = stateOf(id) === 'soon';

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold',
        soon ? SOON_LOOK : onInk ? 'border-white/20 bg-white/10 text-white' : 'border-ink-200 bg-white text-ink-700',
      )}
    >
      {soon ? <Icon name="lock" size={10} strokeWidth={2} /> : null}
      {/* isolated: a Latin brand name inside an Arabic row must not drag its neighbours */}
      <bdi>{name}</bdi>
      {soon ? <span className="font-mono text-mono-sm uppercase ltr:tracking-wide">· {t('cap.soon')}</span> : null}
    </span>
  );
}

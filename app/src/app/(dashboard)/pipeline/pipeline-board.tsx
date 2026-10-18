'use client';

import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';

import { processLatest } from './actions';
import { ClipPreview, type ClipMedia } from './clip-preview';

import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import type { StuckPublish } from '@/lib/studio/derive';
import { useStudio } from '@/lib/studio/provider';
import type { ClipStatus } from '@/lib/types';
import { ClipCard } from '@/components/clips/ClipCard';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { Icon } from '@/components/ui/Icon';
import { Segmented } from '@/components/ui/Segmented';
import { Empty, ErrorState, SkelBlock, SkelLine } from '@/components/ui/States';

type Lane = 'all' | Extract<ClipStatus, 'draft' | 'approved' | 'scheduled'>;

/**
 * The pipeline — the work bench.
 *
 * Active work only: draft, approved, scheduled. The archive lives at `/content`,
 * and keeping them apart is what stops the review queue from being buried under
 * three months of published rows. If a clip is here, something is expected of you.
 *
 * The rows come from the one snapshot `(dashboard)/layout.tsx` already loaded —
 * `view.clips.active` is exactly the old page's `draft | approved | scheduled`
 * filter, derived once instead of re-queried here. The only thing the server half
 * still fetches is the signed media, because a presigned link cannot be snapshot.
 */
export function PipelineBoard({ media }: { media: Record<string, ClipMedia> }) {
  const { view, stateOf, retry, openOverlay, toast } = useStudio();
  const t = useT();
  const router = useRouter();
  const [lane, setLane] = useState<Lane>('all');
  const [starting, setStarting] = useState(false);

  const lanes: Record<Lane, typeof view.clips.active> = {
    all: view.clips.active,
    draft: view.clips.byStatus.draft,
    approved: view.clips.byStatus.approved,
    scheduled: view.clips.byStatus.scheduled,
  };
  const rows = lanes[lane];
  const state = stateOf('pipeline');
  /* published / rejected / failed — the work that left the line */
  const archived = view.clips.total - view.clips.active.length;
  const sourceOf = (id: string) => view.sources.all.find((s) => s.id === id);

  /**
   * The real "process the channel's latest video" trigger.
   *
   * It is wired here rather than taken from the shell's `ProductionActions`: that
   * component labels its primary button `auto.process` but opens the paste-link
   * dialog, so nothing in the new chrome reaches `processLatest`. Dropping it
   * would have deleted the one control that starts a run without a link.
   *
   * The toast is the server's own sentence, never a pre-written success string.
   */
  const runLatest = async (): Promise<void> => {
    if (starting) return;
    setStarting(true);
    const res = await processLatest(null, new FormData());
    setStarting(false);
    toast(res?.ok ? 'ok' : 'bad', res?.message ?? 'Could not start run — check your n8n connection.');
    if (res?.ok) router.refresh();
  };

  const { primaryAction } = view.automation;

  return (
    <>
      <PageHeader
        title={t('pipe.title')}
        lede={t('pipe.lede')}
        actions={
          <>
            {/* R4: with n8n down the primary button changes identity instead of
                greying out — same slot, a job that can actually be done. */}
            {primaryAction.repair ? (
              <ButtonLink
                href={primaryAction.href}
                variant="solid"
                icon="link"
                className="border-warning-ink bg-warning-ink text-white hover:bg-warning-ink/90"
              >
                {t(primaryAction.labelKey)}
              </ButtonLink>
            ) : (
              <Button variant="solid" icon="wand" disabled={starting} onClick={() => void runLatest()}>
                {starting ? 'Starting…' : t('action.processLatest')}
              </Button>
            )}
            <Button variant="outline" icon="link" onClick={() => openOverlay({ kind: 'manualUrl' })}>
              {t('action.pasteLink')}
            </Button>
          </>
        }
      />

      <StatStrip>
        <Stat
          k={t('pipe.stat.review')}
          v={view.clips.counts.draft}
          d={t('pipe.stat.reviewSub')}
          tone={view.clips.counts.draft > 6 ? 'warn' : undefined}
        />
        <Stat k={t('status.approved')} v={view.clips.counts.approved} d={t('pipe.stat.approvedSub')} />
        <Stat
          k={t('status.scheduled')}
          v={view.clips.counts.scheduled}
          d={t('pipe.stat.scheduledSub', { n: view.publishing.overdue.length })}
          tone={view.publishing.overdue.length > 0 ? 'bad' : undefined}
        />
        <Stat k={t('pipe.stat.high')} v={view.clips.readyHighScore.length} d={t('pipe.stat.highSub')} />
      </StatStrip>

      <StuckNotice stuck={view.reconciler} />

      <Segmented<Lane>
        label={t('pipe.filter')}
        grow={false}
        value={lane}
        onChange={setLane}
        items={[
          { key: 'all', label: `${t('action.all')} ${view.clips.active.length}` },
          { key: 'draft', label: `${t('status.draft')} ${view.clips.counts.draft}` },
          { key: 'approved', label: `${t('status.approved')} ${view.clips.counts.approved}` },
          { key: 'scheduled', label: `${t('status.scheduled')} ${view.clips.counts.scheduled}` },
        ]}
      />

      {state === 'loading' ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="rounded-card border border-ink-150 bg-white p-3">
              <div className="flex gap-3">
                <SkelBlock className="h-[152px] w-[86px]" />
                <div className="flex-1">
                  <SkelLine w={70} h={8} />
                  <SkelLine w="90%" h={10} className="mt-3" />
                  <SkelLine w="50%" h={8} className="mt-2" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : state === 'error' ? (
        <ErrorState cause={t('pipe.errorCause')} onRetry={retry} escalated />
      ) : rows.length === 0 ? (
        <LaneEmpty lane={lane} archived={archived} />
      ) : (
        <RevealGroup className="grid gap-4 lg:grid-cols-2">
          {rows.map((clip) => (
            <RevealItem key={clip.id} className="flex flex-col gap-2">
              <ClipCard clip={clip} source={sourceOf(clip.sourceId)} />
              <ClipPreview media={media[clip.id]} caption={clip.caption} />
            </RevealItem>
          ))}
        </RevealGroup>
      )}

      {/* the archive is one navigation away, and says how much is in it */}
      {archived > 0 ? (
        <ButtonLink href="/content" variant="outline" icon="library" className="self-start">
          {t('unit.clips', { n: archived })} finished — view in Content
        </ButtonLink>
      ) : null}
    </>
  );
}

/* ── the lane's empty state ──────────────────────────────────────────────── */

/**
 * "Nothing here yet" and "everything here is finished" are different facts and
 * need different sentences — the old page made that distinction and it survives.
 */
function LaneEmpty({ lane, archived }: { lane: Lane; archived: number }) {
  const t = useT();

  if (lane !== 'all') return <Empty icon="check-circle" headline={t('pipe.emptyLane')} />;

  return archived > 0 ? (
    <Empty
      icon="check-circle"
      headline="All work here is finished"
      body="Every clip has been published or resolved — find them on the Content page. Start a new source video whenever you are ready."
      action={{ label: 'Open Content', href: '/content' }}
    />
  ) : (
    <Empty
      icon="check-circle"
      headline={t('pipe.emptyTitle')}
      body={t('pipe.emptyBody')}
      action={{ label: t('action.openStudio'), href: '/studio' }}
    />
  );
}

/* ── clips stuck mid-publish ─────────────────────────────────────────────── */

/**
 * A publish webhook returning 200 means n8n *accepted* the request — not that the
 * upload worked. When the run dies afterwards the clip sits in "publishing"
 * forever, and forever is the wrong length of time for a state with no exit.
 *
 * The direction is the whole point: the reconciler only ever walks a clip
 * backwards. Being wrong backwards costs one extra click; being wrong forwards
 * posts twice to a public account, and that cannot be taken back.
 */
function StuckNotice({ stuck }: { stuck: StuckPublish[] }) {
  if (stuck.length === 0) return null;

  return (
    <Callout
      tone="warn"
      icon="history"
      title={`${stuck.length} ${stuck.length === 1 ? 'clip stuck' : 'clips stuck'} in "Publishing"`}
    >
      <p className="text-xs leading-relaxed">
        n8n accepted the request with 200, then the workflow run died silently. The reconciler rolls it back to &ldquo;Approved&rdquo; on the next poll —{' '}
        <strong className="font-semibold">it only ever steps backwards</strong>, and never advances anything to &ldquo;Published&rdquo;.
      </p>
      <ul className="mt-2 flex flex-col gap-1">
        {stuck.map((s) => (
          <li
            key={s.clip.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-in border border-warning-line/60 bg-white px-3 py-2"
          >
            <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink-900">{s.clip.caption}</span>
            <span className="ltr-num font-mono text-mono-sm tabular-nums">
              {s.minutesHeld}m / {Math.round(s.expectedSec / 60)}m
            </span>
            <span className="flex items-center gap-[5px] font-mono text-mono-sm text-ink-500">
              <Icon name="arrow-left" size={11} className="rtl:rotate-180" />
              Approved
            </span>
          </li>
        ))}
      </ul>
    </Callout>
  );
}

/* ── the shared sub-page bits ────────────────────────────────────────────── */

/**
 * Reproduced locally, deliberately: the reference kept `StatStrip`/`Stat` in
 * `components/pages/Bits.tsx`, which the transplant never landed (its other
 * exports shadow real subsystems here). Kept route-local rather than inventing a
 * shared file three ports are editing at once — see `needsSharedChange`.
 */
function StatStrip({ children }: { children: ReactNode }) {
  return (
    <dl className="grid grid-cols-2 gap-4 rounded-card border border-ink-150 bg-white p-5 sm:grid-cols-4">
      {children}
    </dl>
  );
}

function Stat({
  k,
  v,
  d,
  tone,
}: {
  k: string;
  v: ReactNode;
  d?: ReactNode;
  tone?: 'ok' | 'warn' | 'bad';
}) {
  return (
    <div className="min-w-0">
      <dt className="eyebrow">{k}</dt>
      <dd>
        <p
          className={cn(
            'mt-2 truncate text-stat font-bold tabular-nums',
            tone === 'ok'
              ? 'text-success-ink'
              : tone === 'warn'
                ? 'text-warning-ink'
                : tone === 'bad'
                  ? 'text-critical-ink'
                  : 'text-ink-900',
          )}
        >
          {v}
        </p>
        {d ? <p className="mt-1 truncate text-xs text-ink-500">{d}</p> : null}
      </dd>
    </div>
  );
}

'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';

import { processLatest } from '@/app/(dashboard)/pipeline/actions';

import { cn } from '@/lib/cn';
import { duration, since } from '@/lib/format';
import { usePrefs, useT } from '@/lib/prefs';
import { deriveQuality } from '@/lib/studio/derive';
import { useStudio } from '@/lib/studio/provider';
import type { SourceVideo } from '@/lib/types';
import { CoverImage } from '@/components/media/cover-image';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Button } from '@/components/ui/Button';
import { CapabilityNote } from '@/components/ui/Capability';
import { Icon } from '@/components/ui/Icon';
import { StatusPill, Tag } from '@/components/ui/Pill';
import { Segmented } from '@/components/ui/Segmented';
import { Empty, ErrorState, PartialNotice, SkelBlock, SkelLine } from '@/components/ui/States';

type Filter = 'all' | 'done' | 'processing' | 'error';

/**
 * The studio's client half — the source library.
 *
 * The intake control sits at the top because it is the only way work enters the
 * system, and everything below it is a consequence. A source that is mid-run shows
 * as a *state*, never as an error: the row is claimed by a live process, and
 * rendering that as a failure is what teaches people to retry the one thing they
 * must not retry.
 *
 * Both header actions are real. "Paste a link" opens the shell's manual-URL sheet,
 * which calls `startClipJob`; "process the latest video" calls `processLatest`
 * here and reports whatever the SERVER said. The design source ended that second
 * one at `toast('info', 'looking for the latest video…')` and looked for nothing.
 */
export function StudioSources({ covers }: { covers: Record<string, string> }): React.ReactElement {
  const { view, stateOf, retry, openOverlay, toast } = useStudio();
  const { locale } = usePrefs();
  const t = useT();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState(false);
  const state = stateOf('sources');

  const buckets: Record<Filter, SourceVideo[]> = {
    all: view.sources.all,
    done: view.sources.done,
    processing: view.sources.processing,
    error: view.sources.failed,
  };
  const rows = buckets[filter];

  /* The real trigger. `processLatest` asks the resolver for the channel's newest
     landscape upload; its message says whether a run actually started, so it is
     shown verbatim rather than replaced by a fixed success string. */
  const runLatest = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    const res = await processLatest(null, new FormData());
    setBusy(false);
    toast(res?.ok ? 'ok' : 'bad', res?.message ?? 'Could not start processing.');
    if (res?.ok) router.refresh();
  };

  return (
    <>
      <PageHeader
        title={t('studio.title')}
        lede={t('studio.lede')}
        actions={
          <>
            <Button variant="solid" icon="wand" onClick={() => openOverlay({ kind: 'manualUrl' })}>
              {t('action.pasteLink')}
            </Button>
            <Button variant="outline" icon="download" disabled={busy} onClick={() => void runLatest()}>
              {t('action.processLatest')}
            </Button>
          </>
        }
      />

      {/* R4 — the automation spine decides whether a run can happen at all, and
          says where to go when it cannot. Replaces the old page's flat note. */}
      {!view.automation.online ? (
        <PartialNotice what={t('alert.n8n.detail')} href="/connections" cta={t('action.fix')} />
      ) : null}

      <StatStrip>
        <Stat
          k={t('studio.stat.sources')}
          v={view.sources.all.length}
          d={t('studio.stat.sourcesSub', { n: view.sources.done.length })}
        />
        <Stat k={t('studio.stat.clips')} v={view.clips.total} d={t('studio.stat.clipsSub')} />
        <Stat
          k={t('studio.stat.running')}
          v={view.sources.processing.length}
          d={view.sources.processing.length > 0 ? t('studio.stat.runningSub') : '—'}
          tone={view.sources.processing.length > 0 ? 'warn' : undefined}
        />
        <Stat
          k={t('studio.stat.failed')}
          v={view.sources.failed.length}
          d={t('studio.stat.failedSub')}
          tone={view.sources.failed.length > 0 ? 'bad' : undefined}
        />
      </StatStrip>

      {view.sources.processing.map((s) => (
        <ClaimNotice key={s.id} source={s} />
      ))}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<Filter>
          label={t('studio.filter')}
          grow={false}
          value={filter}
          onChange={setFilter}
          items={[
            { key: 'all', label: `${t('action.all')} ${view.sources.all.length}` },
            { key: 'done', label: `${t('status.done')} ${view.sources.done.length}` },
            { key: 'processing', label: `${t('status.processing')} ${view.sources.processing.length}` },
            { key: 'error', label: `${t('status.error')} ${view.sources.failed.length}` },
          ]}
        />
        <CapabilityNote id="source.dedupeBeforeDownload" className="max-w-[420px]" />
      </div>

      {state === 'loading' ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="rounded-card border border-ink-150 bg-white p-4">
              <SkelBlock className="h-[120px] w-full" />
              <SkelLine w="80%" h={9} className="mt-3" />
              <SkelLine w="45%" h={7} className="mt-2" />
            </div>
          ))}
        </div>
      ) : state === 'error' ? (
        <ErrorState cause={t('studio.errorCause')} onRetry={retry} escalated />
      ) : rows.length === 0 ? (
        <Empty
          icon="film"
          headline={filter === 'all' ? t('studio.emptyTitle') : t('studio.emptyFilter')}
          body={filter === 'all' ? t('studio.emptyBody') : undefined}
          action={
            filter === 'all'
              ? { label: t('action.pasteLink'), onClick: () => openOverlay({ kind: 'manualUrl' }) }
              : undefined
          }
        />
      ) : (
        <RevealGroup className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((s) => {
            const clips = view.clips.all.filter((c) => c.sourceId === s.id);
            const quality = deriveQuality(s);
            const short = s.status === 'done' && clips.length < 3;

            return (
              <RevealItem key={s.id}>
                <Link
                  href={`/studio/${s.id}`}
                  className="group/src flex h-full flex-col overflow-hidden rounded-card border border-ink-150 bg-white transition-[border-color,transform,box-shadow] duration-240 ease-brand hover:-translate-y-hair hover:border-ink-200 hover:shadow-card"
                >
                  {/**
                   * The poster. The real presigned cover when the source has one —
                   * that link is minted per request on the server and is the reason
                   * this page is not fully client-side. The tinted field underneath
                   * is the fallback, and it also covers the case the owner already
                   * hit: R2 deletes clip objects after ten days, so a signed URL for
                   * a gone key 404s and `CoverImage` swaps to it.
                   */}
                  <span
                    className="relative block h-[116px] overflow-hidden"
                    style={{ background: `linear-gradient(148deg, ${s.tint} 0%, var(--ink-900) 78%)` }}
                  >
                    <CoverImage
                      src={covers[s.id]}
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover"
                      fallback={
                        <>
                          <span aria-hidden className="hatch absolute inset-0 opacity-25" />
                          <span aria-hidden className="grain absolute inset-0" />
                        </>
                      }
                    />
                    <span aria-hidden className="scrim-poster absolute inset-x-0 bottom-0 h-2/3" />
                    <span className="ltr-num absolute bottom-2 start-2 rounded-sm bg-ink-900/60 px-[6px] py-px font-mono text-mono-sm text-white/85 tabular-nums backdrop-blur-[3px]">
                      {duration(s.durationSec)}
                    </span>
                    <span className="absolute end-2 top-2">
                      {s.status === 'done' ? (
                        <StatusPill tone="ok">{t('status.done')}</StatusPill>
                      ) : s.status === 'processing' ? (
                        <StatusPill tone="info" icon="spinner">
                          {t('status.processing')}
                        </StatusPill>
                      ) : s.status === 'error' ? (
                        <StatusPill tone="bad">{t('status.error')}</StatusPill>
                      ) : (
                        <StatusPill tone="muted">{t('status.queued')}</StatusPill>
                      )}
                    </span>
                  </span>

                  <span className="flex flex-1 flex-col gap-2 p-4">
                    <span className="line-clamp-2 text-card font-semibold leading-snug text-ink-900">{s.title}</span>

                    <span className="mt-auto flex flex-wrap items-center gap-2 pt-2">
                      <Tag>{t('unit.clips', { n: clips.length })}</Tag>
                      {quality.known ? (
                        <Tag className={cn(quality.soft && 'border-warning-line text-warning-ink')}>
                          {t('studio.upscale', { n: quality.upscale.toFixed(2) })}
                        </Tag>
                      ) : (
                        <Tag>{t('studio.unknownFrame')}</Tag>
                      )}
                      <span className="ms-auto text-xs text-ink-500">{since(s.createdAt, locale)}</span>
                    </span>

                    {short ? (
                      <span className="flex items-center gap-[6px] text-xs text-warning-ink">
                        <Icon name="alert" size={12} />
                        {t('studio.shortYield', { n: clips.length })}
                      </span>
                    ) : null}

                    {s.error ? (
                      <span className="ltr-num block truncate rounded-in border border-critical-line bg-critical-wash/60 px-2 py-1 font-mono text-mono-sm text-critical-ink">
                        {s.error}
                      </span>
                    ) : null}
                  </span>
                </Link>
              </RevealItem>
            );
          })}
        </RevealGroup>
      )}
    </>
  );
}

/* ── local bits ──────────────────────────────────────────────────────────────
   The design reference kept these in a shared `components/pages/Bits` file that
   was deliberately not landed (it also carried a dozen prototype panels whose
   names shadow real subsystems here). They are two presentational atoms, so they
   live beside the only route that uses them until enough routes want them to earn
   a home in components/ui.
   ────────────────────────────────────────────────────────────────────────────── */

function StatStrip({ children }: { children: ReactNode }): React.ReactElement {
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
}): React.ReactElement {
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

/**
 * "Already processing" is a **state**, not a failure — rendering it as an error
 * trains the owner to retry, which is the one thing that must not happen to a row
 * another run is holding.
 *
 * The reference shipped a "release the claim" button on this notice that called
 * `toast('info', 'the claim was released')` and released nothing. There is no
 * server action that clears `claimed_at`, so the button is not drawn.
 */
export function ClaimNotice({ source }: { source: SourceVideo }): React.ReactElement {
  const { locale } = usePrefs();
  const t = useT();

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-info-line bg-info-wash/60 p-3">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-in border border-info-line bg-white text-info-ink">
        <Icon name="lock" size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-body font-medium text-ink-900">{t('logic.claim.title')}</p>
        <p className="mt-[2px] text-xs text-info-ink">
          {t('logic.claim.body', {
            title: source.title,
            when: source.claimedAt === null ? '—' : since(source.claimedAt, locale),
            n: 15,
          })}
        </p>
      </div>
    </div>
  );
}

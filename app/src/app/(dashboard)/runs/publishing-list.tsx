'use client';

import { motion } from 'framer-motion';
import { Fragment, useMemo } from 'react';

import { cn } from '@/lib/cn';
import { since } from '@/lib/format';
import { SPRING } from '@/lib/motion';
import { nowInstant } from '@/lib/now';
import { useOwnClock } from '@/lib/own-clock';
import { useLocale, useT } from '@/lib/prefs';
import { useWorkspace } from '@/lib/workspace/provider';
import { useReduce } from '@/components/motion/reduce';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { PlatformLogo } from '@/components/ui/PlatformLogo';

import { videoName } from '@/app/(dashboard)/workflows/clips-details';
import { failureWords, isMoving, STATE_TONE, stateWords, waitingWords } from '@/app/(dashboard)/workflows/publish/publication-words';

import { feedRows, trackOf, type PublishingFeed, type TrackStep } from './publishing-feed';

/**
 * ── Publishing, on the Processing page (the owner's word of 2026-11-18, ADR-122) ──
 *
 * A clip sent from its card is seen here from the same rows, in the same words: which clip of which video went to
 * which account, how far it is (sent, with its platform, up), how it stands, when, and its link once it is up. A
 * page that is open hears of every change and reads the rows again (`publishLive`), so nothing here is asked for by
 * hand. What a row says is the row's: the three steps claim nothing for a clip that was refused.
 */

/** A publication's three steps, drawn: a check for one behind it, a dot that breathes for the one it is in. */
function Track({ steps }: { steps: readonly TrackStep[] }) {
  return (
    <span aria-hidden className="hidden items-center sm:flex">
      {steps.map((step, index) => (
        <Fragment key={index}>
          {index > 0 ? <span className={cn('h-px w-4', step === 'ahead' ? 'bg-ink-200' : 'bg-ink-900')} /> : null}
          <span
            className={cn(
              'grid size-4 place-items-center rounded-full',
              step === 'done' ? 'bg-ink-900 text-white' : step === 'going' ? 'bg-white ring-2 ring-inset ring-info-ink' : 'bg-white ring-1 ring-inset ring-ink-200',
            )}
          >
            {step === 'done' ? <Icon name="check" size={9} strokeWidth={3} /> : step === 'going' ? <span className="size-1.5 animate-pulse rounded-full bg-info-ink motion-reduce:animate-none" /> : null}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

export function PublishingList({ feed }: { feed: PublishingFeed }) {
  const t = useT();
  const locale = useLocale();
  const reduce = useReduce();
  const ownClock = useOwnClock(locale);
  const { view } = useWorkspace();
  const rows = useMemo(() => feedRows(feed.publications, feed.accounts, nowInstant().getTime()), [feed]);

  return (
    <Card>
      <CardHead title={t('runs.pub.title')} sub={rows.length > 0 ? t('runs.pub.count', { n: rows.length }) : undefined} />
      <p className="-mt-2 mb-3 text-xs leading-relaxed text-ink-600">{t('runs.pub.lede')}</p>
      {rows.length === 0 ? (
        <p className="flex items-center gap-2 text-body text-ink-700">
          <Icon name="send" size={14} className="shrink-0 text-ink-500" />
          {t('runs.pub.none')}
        </p>
      ) : (
        <ul>
          {rows.map(({ publication, account }) => {
            const run = view.data.runs.find((candidate) => candidate.id === publication.runId) ?? null;
            const clip = t('clips.clip.title', { n: publication.clipNumber });
            const steps = trackOf(publication.status);
            const waiting = waitingWords(publication.status, publication.error);
            return (
              <li key={publication.id} className="rule-dotted flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                {account ? (
                  <PlatformLogo id={account.platform} box="size-9 shrink-0 rounded-full ring-1 ring-ink-150" />
                ) : (
                  <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-white text-ink-500 ring-1 ring-ink-150">
                    <Icon name="unlink" size={15} />
                  </span>
                )}
                <div className="min-w-[min(100%,12rem)] flex-1">
                  <p dir={account ? 'auto' : undefined} className="align-page truncate text-body font-semibold text-ink-900">
                    {account ? account.name : t('runs.pub.gone')}
                  </p>
                  <p dir="auto" className="align-page truncate text-xs text-ink-600">
                    {run ? t('runs.pub.clipOf', { clip, video: videoName(t, run, locale) }) : clip}
                  </p>
                  {publication.status === 'failed' ? <p className="mt-0.5 text-xs text-critical-ink">{t(failureWords(publication.error))}</p> : null}
                  {waiting ? <p className="mt-0.5 text-xs text-ink-700">{t(waiting)}</p> : null}
                </div>
                {steps ? <Track steps={steps} /> : null}
                {/* the badge arrives again each time what it says changes */}
                <motion.span key={publication.status} initial={reduce ? false : { scale: 0.6 }} animate={{ scale: 1 }} transition={SPRING.pop} className="shrink-0">
                  <StatusPill tone={STATE_TONE[publication.status]} live={isMoving(publication.status)}>
                    {t(stateWords(publication.status, account?.platform ?? null))}
                  </StatusPill>
                </motion.span>
                <span className="shrink-0 text-xs tabular-nums text-ink-600 sm:min-w-[7rem] sm:text-end">
                  {publication.status !== 'scheduled' || !publication.scheduledFor
                    ? since(publication.updatedAt, locale)
                    : ownClock
                      ? t('pub.at', { time: ownClock.full(publication.scheduledFor) })
                      : null}
                </span>
                {publication.permalink ? (
                  <a
                    href={publication.permalink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="grid size-7 shrink-0 place-items-center rounded-full text-brand-700 transition-colors duration-150 ease-brand hover:bg-white"
                  >
                    <Icon name="external" size={14} />
                    <span className="sr-only">
                      {t('pubstate.open')} — {account?.name ?? clip} {t('clips.clip.newTab')}
                    </span>
                  </a>
                ) : (
                  <span aria-hidden className="size-7 shrink-0" />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

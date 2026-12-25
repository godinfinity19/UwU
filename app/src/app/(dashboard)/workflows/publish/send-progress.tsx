'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { useEffect, useRef } from 'react';

import { cn } from '@/lib/cn';
import type { MessageKey } from '@/lib/messages';
import { DUR, EASE, SPRING } from '@/lib/motion';
import { useLocale, useT } from '@/lib/prefs';
import { PUBLISHING_ON_PROCESSING } from '@/lib/publishing/processing-link';
import type { Publication } from '@/lib/publishing/publications';
import { Drawn, type DrawnMark } from '@/components/motion/Drawn';
import { useReduce } from '@/components/motion/reduce';
import { Button } from '@/components/ui/Button';
import { StatusPill, type Tone } from '@/components/ui/Pill';
import { PlatformLogo, platformNameOf } from '@/components/ui/PlatformLogo';

import type { DraftAccount } from '@/lib/publishing/draft';
import { failureWords, isMoving, stateWords } from './publication-words';
import { overallOf, progressOf, verdictOf, type Overall, type Sent, type Verdict } from './send-model';

/**
 * ── A clip on its way, in front of the person (the owner's word of 2026-11-18, ADR-122) ──
 *
 * The publish button leaves its place, becomes a round mark in the middle of the window and counts the accounts as
 * each answers: a ring that fills by the share of them that have, with the account being sent now in its middle.
 * Nothing is guessed: the ring moves only when an account answers. When the last one has, the mark fills and its
 * sign is drawn: a check when every account took the clip, a bang when something needs a look, a cross when none
 * took it. Under it, one line for each account says how it stands, in the product's words, and keeps saying so as
 * its platform moves on (`publications`, read again by the page, as the Processing page reads them). The window can
 * be closed at any time: the sending goes on.
 */

/** The shared element the publish button and this mark are, so one becomes the other. */
export const SEND_MARK_ID = 'publish-send-mark';

/** One account's line; a window of several stories has one for each story and account, the story named on it (StoryX). */
export type SendRow = { readonly account: DraftAccount; readonly sent: Sent | null; readonly story?: number };

const rowKey = (row: SendRow): string => `${row.story ?? ''}:${row.account.id}`;

export type Sending = {
  readonly rows: readonly SendRow[];
  /** the first row being sent now; past the last once every account has answered */
  readonly at: number;
  /** how many rows, from `at`, the request in flight holds: the server uploads them one after another */
  readonly flight?: number;
  readonly scheduled: boolean;
};

const RING = { size: 104, stroke: 5 } as const;
const RADIUS = (RING.size - RING.stroke) / 2;

const MARK: Record<Overall, { readonly fill: string; readonly sign: DrawnMark }> = {
  ok: { fill: 'bg-success-lift', sign: 'check' },
  review: { fill: 'bg-warning-lift', sign: 'bang' },
  failed: { fill: 'bg-critical-lift', sign: 'cross' },
};

const HEAD: Record<Overall, { readonly title: MessageKey; readonly sub: MessageKey }> = {
  ok: { title: 'pub.send.ok', sub: 'pub.send.ok.sub' },
  review: { title: 'pub.send.review', sub: 'pub.send.review.sub' },
  failed: { title: 'pub.send.failed', sub: 'pub.send.failed.sub' },
};

const VERDICT_TONE: Record<Verdict, Tone> = { done: 'ok', moving: 'info', failed: 'bad', attention: 'warn' };

/** A row as it stands now: what was answered, moved on by what the page has read of its publication since. */
function standing(row: SendRow, publications: readonly Publication[]): Sent | null {
  if (row.sent?.kind !== 'answered') return row.sent;
  const live = publications.find((publication) => publication.accountId === row.account.id && (row.story === undefined || publication.clipNumber === row.story));
  if (!live || live.status === row.sent.status) return row.sent;
  return { kind: 'answered', status: live.status, key: live.status === 'failed' ? failureWords(live.error) : row.sent.key };
}

export function SendOverlay({
  n,
  title,
  sending,
  publications,
  onClose,
  onBack,
}: {
  n: number;
  /** what is being sent, while it is: the clip's number unless the window names it otherwise */
  title?: string;
  sending: Sending;
  /** the clip's publications as the page last read them; a window of stories hands in the run's */
  publications: readonly Publication[];
  onClose: () => void;
  /** back to what was typed, to mend it and send again */
  onBack: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const reduce = useReduce();
  const close = useRef<HTMLButtonElement | null>(null);
  const rows = sending.rows.map((row) => ({ ...row, sent: standing(row, publications) }));
  const answered = rows.filter((row) => row.sent !== null).length;
  const done = answered === rows.length;
  const overall: Overall | null = done ? overallOf(rows.flatMap((row) => (row.sent ? [row.sent] : []))) : null;
  // the ring shows the first account of the request in flight, and the line names every one of them
  const now = rows[sending.at]?.account ?? null;
  const flying = rows.slice(sending.at, sending.at + Math.max(1, sending.flight ?? 1)).map((row) => row.account.name);
  const flyingNames = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(flying);
  const share = progressOf(answered, rows.length);

  // the button that was pressed has left: focus goes to the one control that is always here, without taking the view
  // with it, since a long list (a timeline of stories, two rows for each) would scroll the mark and its words away
  useEffect(() => {
    close.current?.focus({ preventScroll: true });
  }, []);

  const head = overall ? (sending.scheduled && overall === 'ok' ? { title: 'pub.send.scheduled', sub: 'pub.send.scheduled.sub' } as const : HEAD[overall]) : null;

  return (
    <div className="size-full">
      <motion.div aria-hidden initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: DUR.med, ease: EASE }} className="absolute inset-0 bg-white" />
      {/* the mark stands in the window's very middle (the owner's word): what is being said above it, the accounts under
          it, each in a row as tall as the other while there is room, and the whole scrolling once there is not */}
      <div className="relative grid size-full grid-rows-[minmax(min-content,1fr)_auto_minmax(min-content,1fr)] justify-items-center gap-y-5 overflow-y-auto px-5 py-6">
        <div role="status" className="flex flex-col items-center gap-1 self-end text-center">
          <h3 className="text-tile font-semibold text-ink-900">{head ? t(head.title) : (title ?? t('pub.send.sending', { n }))}</h3>
          <p className="max-w-[44ch] text-body text-ink-600">
            {head ? t(head.sub) : now ? `${t('pub.send.to', { name: flyingNames })} · ${t('pub.send.count', { done: answered, total: rows.length })}` : t('pub.send.count', { done: answered, total: rows.length })}
          </p>
        </div>

        <motion.div
          layoutId={SEND_MARK_ID}
          transition={SPRING.morph}
          style={{ borderRadius: 999, width: RING.size, height: RING.size }}
          className={cn('relative grid shrink-0 place-items-center transition-colors duration-300 ease-brand', overall ? MARK[overall].fill : 'bg-white shadow-card')}
        >
          {overall ? (
            <motion.span key={overall} initial={reduce ? false : { scale: 0.5 }} animate={{ scale: 1 }} transition={SPRING.pop} className="grid place-items-center text-ink-900">
              <Drawn mark={MARK[overall].sign} size={48} strokeWidth={2.5} delay={0.1} />
            </motion.span>
          ) : (
            <>
              <svg aria-hidden width={RING.size} height={RING.size} viewBox={`0 0 ${RING.size} ${RING.size}`} className="absolute inset-0 -rotate-90">
                <circle cx={RING.size / 2} cy={RING.size / 2} r={RADIUS} fill="none" stroke="var(--ink-150)" strokeWidth={RING.stroke} />
                <motion.circle
                  cx={RING.size / 2}
                  cy={RING.size / 2}
                  r={RADIUS}
                  fill="none"
                  stroke="var(--brand-500)"
                  strokeWidth={RING.stroke}
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: share }}
                  transition={reduce ? { duration: 0 } : SPRING.settle}
                />
              </svg>
              {/* life while an account has not answered: a short arc going round, which says nothing of how far it is */}
              <svg aria-hidden width={RING.size} height={RING.size} viewBox={`0 0 ${RING.size} ${RING.size}`} className="absolute inset-0 animate-spin [animation-duration:1.4s] motion-reduce:hidden">
                <circle
                  cx={RING.size / 2}
                  cy={RING.size / 2}
                  r={RADIUS}
                  fill="none"
                  stroke="var(--brand-lift)"
                  strokeWidth={RING.stroke}
                  strokeLinecap="round"
                  strokeDasharray={`${RADIUS * 0.5} ${RADIUS * 6}`}
                />
              </svg>
              <AnimatePresence mode="popLayout" initial={false}>
                {now ? (
                  <motion.span
                    key={now.id}
                    initial={reduce ? false : { scale: 0.6, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={reduce ? { opacity: 0 } : { scale: 0.6, opacity: 0 }}
                    transition={SPRING.pop}
                  >
                    <PlatformLogo id={now.platform} box="size-14 rounded-full ring-1 ring-ink-150" />
                  </motion.span>
                ) : null}
              </AnimatePresence>
            </>
          )}
        </motion.div>

        <div className="flex w-full flex-col items-center gap-4 self-start">
          <ul className="sheet-tile flex w-full max-w-[34rem] flex-col px-3.5">
            {rows.map((row, index) => (
              <Row key={rowKey(row)} row={row} going={!done && index === sending.at} />
            ))}
          </ul>

          <div className="flex flex-wrap items-center justify-center gap-2">
            {overall && overall !== 'ok' ? (
              <Button variant={overall === 'failed' ? 'solid' : 'paper'} icon="edit" onClick={onBack}>
                {t('pub.send.back')}
              </Button>
            ) : null}
            <Button ref={close} variant={overall && overall !== 'failed' ? 'solid' : 'paper'} onClick={onClose}>
              {done ? t('pub.send.done') : t('action.close')}
            </Button>
            {overall && overall !== 'failed' ? (
              <Link href={PUBLISHING_ON_PROCESSING} className="inline-flex h-[38px] items-center gap-1.5 rounded-full px-3 text-sm font-medium text-brand-700 underline-offset-2 hover:underline">
                {t('pub.send.follow')}
              </Link>
            ) : null}
          </div>
          {done ? null : <p className="text-xs text-ink-600">{t('pub.send.keep')}</p>}
        </div>
      </div>
    </div>
  );
}

/** One account's line: waiting its turn, being sent, or how its platform answered. */
function Row({ row, going }: { row: SendRow; going: boolean }) {
  const t = useT();
  const reduce = useReduce();
  const { account, sent } = row;
  const verdict = sent ? verdictOf(sent) : null;
  const words =
    sent === null
      ? going
        ? t('pub.send.going')
        : t('pub.send.waiting')
      : sent.kind === 'answered'
        ? t(stateWords(sent.status, account.platform))
        : t('pubstate.failed');
  const reason =
    sent === null
      ? null
      : sent.kind === 'silent'
        ? t('pub.send.noAnswer')
        : sent.kind === 'refused'
          ? t(sent.key, sent.params)
          : sent.key
            ? t(sent.key)
            : null;
  return (
    <li className="rule-dotted flex items-start gap-3 py-3">
      <PlatformLogo id={account.platform} box={cn('size-9 shrink-0 rounded-full ring-1 ring-ink-150', sent === null && !going && 'platform-logo')} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            {row.story === undefined ? null : <span className="text-xs font-semibold text-ink-900">{t('clips.story.title', { n: row.story })}</span>}
            <bdi className="truncate text-body font-semibold text-ink-900">{account.name}</bdi>
            <span className="text-xs text-ink-600">{platformNameOf(account.platform)}</span>
          </p>
          {/* the badge arrives again each time what it says changes */}
          <motion.span key={`${verdict ?? (going ? 'going' : 'waiting')}-${words}`} initial={reduce ? false : { scale: 0.6 }} animate={{ scale: 1 }} transition={SPRING.pop} className="shrink-0">
            <StatusPill tone={verdict ? VERDICT_TONE[verdict] : going ? 'info' : 'muted'} live={going || (sent?.kind === 'answered' && isMoving(sent.status))}>
              {words}
            </StatusPill>
          </motion.span>
        </div>
        {reason ? <p className={cn('mt-1 text-xs leading-relaxed', verdict === 'failed' ? 'text-critical-ink' : 'text-warning-ink')}>{reason}</p> : null}
      </div>
    </li>
  );
}

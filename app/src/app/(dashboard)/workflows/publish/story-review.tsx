'use client';

import { useOwnClock } from '@/lib/own-clock';
import { usePrefs, useT } from '@/lib/prefs';
import { Icon } from '@/components/ui/Icon';
import { PlatformLogo, platformNameOf } from '@/components/ui/PlatformLogo';

import type { DraftAccount, WhenDraft } from '@/lib/publishing/draft';
import { GapField } from './gap-field';
import { Rise } from './motion';
import { Fact, Standing } from './review';
import type { GapDraft, Slot, StoryDraft, Timed } from './story-model';
import { WhenSection } from './when';

/**
 * ── A story's last step: when, and where (StoryX, ADR-141 #5) ────────────────
 *
 * One story: now, or a time chosen by hand. Several: the first now or at a time, the gap after each, and the
 * timeline they make, each story by its number with the time it goes in the reader's own clock, the last named with
 * its clock. Then one line for each account the stories go to, saying they go as stories and whether they say they
 * were made with AI. A story waits with us, never with its platform: the time's hint says so.
 */

export type StoryReviewProps = {
  accounts: readonly DraftAccount[];
  draft: StoryDraft;
  /** the stories this window sends, by number, in their order */
  stories: readonly number[];
  /** the run's stories left out of this window: their length is not one a story takes */
  left: readonly number[];
  start: WhenDraft;
  onStart: (next: WhenDraft) => void;
  gap: GapDraft;
  onGap: (next: GapDraft) => void;
  /** the timeline as the window's clock last read it */
  timed: Timed;
  nowMs: number;
};

/** A story's time in the list: "Now" for one sent as the button is held, its day and time otherwise. */
function SlotTime({ slot }: { slot: Slot }) {
  const t = useT();
  const ownClock = useOwnClock(usePrefs().locale);
  return <span className="ms-auto shrink-0 text-sm tabular-nums text-ink-800">{slot.when.mode === 'now' ? t('pub.when.now') : ownClock?.dayTime(slot.when.at)}</span>;
}

/** The stories in the order they go, each with its time, and the last one's time with its clock named. */
function Timeline({ timed, left }: { timed: Timed; left: readonly number[] }) {
  const t = useT();
  const ownClock = useOwnClock(usePrefs().locale);
  const last = timed.ok ? timed.slots.at(-1) : undefined;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="eyebrow">{t('pub.story.order')}</h3>
      {timed.ok ? (
        <ol className="sheet-tile flex flex-col px-3.5">
          {timed.slots.map((slot) => (
            <li key={slot.n} className="rule-dotted flex items-center gap-3 py-2.5">
              {/* a story's own shape, its number on it */}
              <span aria-hidden className="grid h-8 w-5 shrink-0 place-items-center rounded-sm bg-brand-600 text-xs font-semibold tabular-nums text-white">
                {slot.n}
              </span>
              <span className="text-body font-medium text-ink-900">{t('clips.story.title', { n: slot.n })}</span>
              <SlotTime slot={slot} />
            </li>
          ))}
        </ol>
      ) : timed.key === 'pub.story.tooFar' ? (
        <p role="status" className="flex items-center gap-1.5 text-xs font-medium text-critical-ink">
          <Icon name="alert" size={12} className="shrink-0" />
          {t(timed.key)}
        </p>
      ) : null}
      {last && last.when.mode === 'schedule' && ownClock ? <p className="text-xs text-ink-700">{t('pub.story.last', { time: ownClock.full(last.when.at) })}</p> : null}
      {left.map((n) => (
        <p key={n} className="text-xs text-warning-ink">
          {t('pub.story.leftOut', { n })}
        </p>
      ))}
    </section>
  );
}

export function StoryReviewStep({ accounts, draft, stories, left, start, onStart, gap, onGap, timed, nowMs }: StoryReviewProps) {
  const t = useT();
  const many = stories.length > 1;
  const going = accounts.filter((account) => draft.chosen.includes(account.id) && !account.blocked);
  const words = many
    ? { legend: t('pub.story.first'), nowHint: t('pub.story.now.hint'), laterHint: t('pub.story.later.hint'), hint: t('pub.story.when.hint') }
    : { hint: t('pub.story.when.hint') };
  return (
    <div className="flex flex-col gap-5">
      <Rise index={0}>
        <WhenSection value={start} onChange={onStart} nowMs={nowMs} words={words} />
      </Rise>
      {many ? (
        <>
          <Rise index={1}>
            <GapField value={gap} onChange={onGap} />
          </Rise>
          <Rise index={2}>
            <Timeline timed={timed} left={left} />
          </Rise>
        </>
      ) : null}
      <Rise index={many ? 3 : 1}>
        <section className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="eyebrow">{t('pub.review.title')}</h3>
            {going.length > 0 ? <span className="text-xs tabular-nums text-ink-600">{t('pub.review.count', { n: going.length })}</span> : null}
          </div>
          {going.length === 0 ? (
            <p className="sheet-note flex items-center gap-2 px-3.5 py-3 text-body text-ink-700">
              <Icon name="info" size={14} className="shrink-0 text-ink-500" />
              {t('pub.window.none')}
            </p>
          ) : (
            <ul className="sheet-tile flex flex-col px-3.5">
              {going.map((account, index) => {
                const options = account.platform === 'facebook' ? draft.facebook : draft.instagram;
                return (
                  <li key={account.id} className="rule-dotted flex items-start gap-3 py-3">
                    <PlatformLogo id={account.platform} box="size-9 shrink-0 rounded-full ring-1 ring-ink-150" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                          <bdi className="truncate text-body font-semibold text-ink-900">{account.name}</bdi>
                          <span className="text-xs text-ink-600">{platformNameOf(account.platform)}</span>
                        </p>
                        <Standing ready index={index} />
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Fact>{t('pub.story.kind')}</Fact>
                        {options.aiLabel ? <Fact>{t('pub.f.aiLabel')}</Fact> : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </Rise>
    </div>
  );
}

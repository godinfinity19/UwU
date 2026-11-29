'use client';

import { motion } from 'framer-motion';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';

import { inOwnClock } from '@/lib/format';
import { SPRING } from '@/lib/motion';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { usePrefs, useT } from '@/lib/prefs';
import { shownAccountName } from '@/lib/publishing/platforms';
import type { Publication } from '@/lib/publishing/publications';
import { useWorkspace } from '@/lib/workspace/provider';
import { useReduce } from '@/components/motion/reduce';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { PlatformLogo } from '@/components/ui/PlatformLogo';
import { UndoButton } from '@/components/ui/UndoButton';

import { useClipsSource } from './clips-source';
import type { DraftView, RunPublishing } from './publish-actions';
import type { DraftAccount } from './publish/draft';
import { failureWords, isMoving, MOVING, STATE_TONE, stateWords } from './publish/publication-words';

/**
 * ── A clip, published to the organisation's accounts ─────────────────────────
 *
 * What a clip's card reads and says of its publishing: where it went and how each stands, when one waits for its
 * time and the way to call it off (ADR-108, ADR-117). While a Reel is on its way, or one waiting has reached its
 * time, the page asks again every fifteen seconds while its tab is shown; the server moves an Instagram container
 * no faster than once a minute, as Meta asks, and the minute's scheduler moves everything when no page is open.
 */

/** How often a page with a Reel on its way asks again. */
const ADVANCE_EVERY_MS = 15_000;
/** The least time between a card's own read and the one a change elsewhere asks of it. */
const LIVE_REREAD_MIN_MS = 3_000;
/** A Facebook Reel is 3 to 90 seconds (`lib/meta/reels.ts`, which is the server's). */
const PAGE_REEL = { min: 3, max: 90 } as const;

/** Whether asking again can show anything new: one is moving, or one waiting has reached its time. */
function worthAsking(publications: readonly Publication[], nowMs: number): boolean {
  return publications.some(
    (publication) =>
      isMoving(publication.status) ||
      (publication.status === 'scheduled' && publication.scheduledFor !== null && Date.parse(publication.scheduledFor) <= nowMs),
  );
}

export type RunPublishingState = {
  readonly state: RunPublishing | null;
  readonly reload: () => Promise<void>;
  /** the run's publications as an action answered them */
  readonly replace: (publications: readonly Publication[]) => void;
};

/**
 * The run's accounts and publications: read as the card shows, again while one moves or reaches its time, and again
 * whenever the dashboard reads itself again. That last one is how a card hears what it did not do itself (ADR-122):
 * the organisation's room tells every open page that a publication changed (`publishLive`), the dashboard re-reads
 * (`LiveUpdates`), and a run's publications, which are not part of that read, follow it here. So a clip the
 * minute's scheduler started, or one sent from another tab, shows for every role without being asked.
 */
export function useRunPublishing(runId: string): RunPublishingState {
  const { publishing } = useClipsSource();
  const { view } = useWorkspace();
  const mayPost = can(useRole(), 'publishing.post');
  const [state, setState] = useState<RunPublishing | null>(null);
  const latest = useRef<readonly Publication[]>([]);
  const readAt = useRef(0);
  const seen = useRef(view);

  const reload = useCallback(async () => {
    readAt.current = Date.now();
    const res = await publishing.read(runId);
    if (res.ok) setState(res.value);
  }, [publishing, runId]);
  const replace = useCallback((publications: readonly Publication[]) => setState((now) => (now ? { ...now, publications } : now)), []);

  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    if (seen.current === view) return undefined;
    seen.current = view;
    // after its own last read by at least the floor, never dropped: a burst of changes is one read, and a read
    // could never set off the next one at once
    const timer = setTimeout(() => void reload(), Math.max(0, LIVE_REREAD_MIN_MS - (Date.now() - readAt.current)));
    return () => clearTimeout(timer);
  }, [view, reload]);
  useEffect(() => {
    latest.current = state?.publications ?? [];
  }, [state]);

  const watching = state?.publications.some((publication) => MOVING.includes(publication.status) || publication.status === 'scheduled') ?? false;
  useEffect(() => {
    if (!watching || !mayPost) return undefined;
    const timer = setInterval(() => {
      if (document.hidden || !worthAsking(latest.current, Date.now())) return;
      void publishing.advance(runId).then((res) => {
        if (res.ok) replace(res.value.publications);
      });
    }, ADVANCE_EVERY_MS);
    return () => clearInterval(timer);
  }, [watching, mayPost, publishing, runId, replace]);

  return { state, reload, replace };
}

/** An account as the page names it, by its id; empty for one that is no longer there. */
export function accountNamer(state: RunPublishing): (id: string) => string {
  return (id) => {
    const account = state.accounts.find((candidate) => candidate.id === id);
    return account ? shownAccountName(account) : '';
  };
}

/**
 * The accounts a clip can be published to, as the publish window takes them: the connected ones, an Instagram
 * account standing with the Page it came with, and a Page that cannot take a clip of this length saying so.
 */
export function draftAccountsOf(state: RunPublishing, seconds: number | null): DraftAccount[] {
  const nameOf = accountNamer(state);
  const fitsPageReel = seconds !== null && seconds >= PAGE_REEL.min && seconds <= PAGE_REEL.max;
  return state.accounts
    .filter((account) => account.status === 'connected')
    .map((account) => ({
      id: account.id,
      platform: account.platform,
      name: nameOf(account.id),
      blocked: account.platform === 'facebook' && !fitsPageReel ? 'pub.err.length' : null,
      pairedWith: account.parentId,
    }));
}

/** A publication waiting for its time: when, in the reader's own clock, and "Call off" with its question. */
function WaitingLine({ publication, name, mayCancel, onCalledOff }: { publication: Publication; name: string; mayCancel: boolean; onCalledOff: (publications: readonly Publication[]) => void }) {
  const t = useT();
  const { locale } = usePrefs();
  const { toast } = useWorkspace();
  const { publishing } = useClipsSource();
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const opener = useRef<HTMLButtonElement | null>(null);
  const keep = useRef<HTMLButtonElement | null>(null);
  const wasAsking = useRef(false);

  // the question takes focus on its safe answer, and gives it back to "Call off" when it is answered "keep it"
  useEffect(() => {
    if (asking) keep.current?.focus();
    else if (wasAsking.current) opener.current?.focus();
    wasAsking.current = asking;
  }, [asking]);

  if (!publication.scheduledFor) return null;
  const at = t('pub.at', { time: inOwnClock(publication.scheduledFor, locale) });

  const callOff = (): void =>
    start(async () => {
      const res = await publishing.cancel(publication.id);
      if (!res.ok) {
        toast('bad', t(res.key, res.params));
        setAsking(false);
        return;
      }
      toast('ok', t('pub.cancelled'));
      onCalledOff(res.value.publications);
    });

  if (asking) {
    return (
      <div className="sheet-note flex w-full flex-col gap-1.5 p-2">
        <p className="text-ink-800">{t('pub.cancel.confirm')}</p>
        <div className="flex flex-wrap gap-1.5">
          <UndoButton label={t('pub.cancel.yes')} doneLabel={t('undo.cancelled')} icon="close" tone="danger" context={name} disabled={pending} onCommit={callOff} />
          <Button ref={keep} size="sm" variant="ghost" onClick={() => setAsking(false)}>
            {t('pub.cancel.no')}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5">
      <span className="inline-flex items-center gap-1 text-ink-700">
        <Icon name="clock" size={12} className="shrink-0" />
        {at}
      </span>
      {mayCancel ? (
        <button ref={opener} type="button" onClick={() => setAsking(true)} className="font-medium text-brand-700 hover:underline">
          {t('pub.cancel')}
          <span className="sr-only"> — {name}</span>
        </button>
      ) : null}
    </div>
  );
}

/**
 * A clip's draft, waiting for a person's go (ADR-143): that it is ready, why it waits (the writer wrote it all, or our
 * plain words stand in for it, or the writer found something sensitive), and the way to set it aside, its words
 * dropped with it after the five seconds every removal waits. Its send is the card's own button, which opens the
 * publish window filled from it.
 */
export function DraftNote({ draft, context, onSetAside }: { draft: DraftView; context: string; onSetAside: () => void }) {
  const t = useT();
  const why = draft.sensitive.length > 0 ? 'clips.draft.sensitive' : draft.written ? 'clips.draft.written' : 'clips.draft.plain';
  return (
    <div className="sheet-note flex flex-col gap-1.5 rounded-in p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusPill tone={draft.sensitive.length > 0 ? 'warn' : 'info'} icon={draft.sensitive.length > 0 ? 'alert' : 'sparkles'}>
          {t('clips.draft.ready')}
        </StatusPill>
        <UndoButton label={t('clips.draft.setAside')} doneLabel={t('undo.removed')} icon="close" context={context} onCommit={onSetAside} />
      </div>
      <p className="text-xs leading-relaxed text-ink-700">{t(why)}</p>
    </div>
  );
}

/**
 * Where one clip went: a line for each account it was sent to, with its platform's own logo, how it stands (a badge
 * that arrives again each time that changes, turning while its platform still holds it), its link once it is up,
 * its time and "Call off" while it waits, and why when it was refused.
 */
export function ClipWent({ n, publishing }: { n: number; publishing: RunPublishingState }) {
  const t = useT();
  const reduce = useReduce();
  const mayPost = can(useRole(), 'publishing.post');
  const { state } = publishing;
  if (!state) return null;
  const nameOf = accountNamer(state);
  const mine = state.publications.filter((publication) => publication.clipNumber === n);

  return (
    <div className="flex flex-col gap-1.5">
      <p className="eyebrow">{t('clips.card.went')}</p>
      {mine.length === 0 ? (
        <p className="text-xs text-ink-600">{t('clips.card.nowhere')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {mine.map((publication) => {
            const account = state.accounts.find((candidate) => candidate.id === publication.accountId);
            const name = nameOf(publication.accountId);
            return (
              // the name on a line of its own, so a card's width never cuts it for the badge; how it stands under it
              <li key={publication.id} className="flex items-start gap-1.5 text-xs text-ink-700">
                {account ? <PlatformLogo id={account.platform} box="mt-0.5 size-5 shrink-0 rounded-full ring-1 ring-ink-150" /> : null}
                <div className="min-w-0 flex-1">
                  <div className="flex min-h-6 items-center gap-1.5">
                    <span dir="auto" className="align-page min-w-0 flex-1 truncate font-medium text-ink-900">
                      {name}
                    </span>
                    {publication.permalink ? (
                      <a
                        href={publication.permalink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="grid size-6 shrink-0 place-items-center rounded-full text-brand-700 transition-colors duration-150 ease-brand hover:bg-ink-50"
                      >
                        <Icon name="external" size={13} />
                        <span className="sr-only">
                          {t('pubstate.open')} — {name} {t('clips.clip.newTab')}
                        </span>
                      </a>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <motion.span key={publication.status} initial={reduce ? false : { scale: 0.6 }} animate={{ scale: 1 }} transition={SPRING.pop} className="shrink-0">
                      <StatusPill tone={STATE_TONE[publication.status]} live={isMoving(publication.status)}>
                        {t(stateWords(publication.status, account?.platform ?? null))}
                      </StatusPill>
                    </motion.span>
                    {publication.status === 'scheduled' ? <WaitingLine publication={publication} name={name} mayCancel={mayPost} onCalledOff={publishing.replace} /> : null}
                  </div>
                  {publication.status === 'failed' ? <p className="mt-1 text-critical-ink">{t(failureWords(publication.error))}</p> : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

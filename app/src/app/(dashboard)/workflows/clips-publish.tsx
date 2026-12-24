'use client';

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { joinNames } from '@/lib/engines/names';
import { inOwnClock } from '@/lib/format';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { usePrefs, useT } from '@/lib/prefs';
import { facebookDoor } from '@/lib/publishing/options/compose';
import { shownAccountName } from '@/lib/publishing/platforms';
import { inPlatformOrder } from '@/lib/publishing/published';
import type { Publication } from '@/lib/publishing/publications';
import { useSteadyId } from '@/lib/steady-id';
import { useWorkspace } from '@/lib/workspace/provider';
import type { PublishingPlatform } from '@/types/db';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PlatformLogo, platformNameOf } from '@/components/ui/PlatformLogo';
import { PlatformStack } from '@/components/ui/PlatformStack';
import { UndoButton } from '@/components/ui/UndoButton';

import { useClipsSource } from './clips-source';
import type { DraftView, RunPublishing } from './publish-actions';
import type { DraftAccount } from './publish/draft';
import { failureWords, isMoving, MOVING, stateWords, waitingWords } from './publish/publication-words';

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
 * account standing with the Page it came with, and a Page that takes a clip of this length through neither of its
 * doors saying so (a Reel or a Page video, `facebookDoor`, the server's own rule).
 */
export function draftAccountsOf(state: RunPublishing, seconds: number | null): DraftAccount[] {
  const nameOf = accountNamer(state);
  const pageTakesIt = facebookDoor(seconds) !== null;
  return state.accounts
    .filter((account) => account.status === 'connected')
    .map((account) => ({
      id: account.id,
      platform: account.platform,
      name: nameOf(account.id),
      blocked: account.platform === 'facebook' && !pageTakesIt ? 'pub.err.length' : null,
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
  const why = waitingWords(publication.status, publication.error);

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
      {why ? <span className="basis-full text-ink-700">{t(why)}</span> : null}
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
  const sensitive = draft.sensitive.length > 0;
  const why = sensitive ? 'clips.draft.sensitive' : draft.written ? 'clips.draft.written' : 'clips.draft.plain';
  // a line of words with its mark, never a badge (the owner's word of 2026-12-05); a draft the writer found something
  // sensitive in wears the soft warm frame, the one way a card asks for a closer look
  return (
    <div className={cn('flex flex-col gap-1.5 p-2.5', sensitive ? 'note-attention' : 'sheet-note rounded-in')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={cn('flex items-center gap-1.5 text-xs font-semibold', sensitive ? 'text-warning-ink' : 'text-brand-700')}>
          <Icon name={sensitive ? 'alert' : 'sparkles'} size={13} className="shrink-0" />
          {t('clips.draft.ready')}
        </p>
        <UndoButton label={t('clips.draft.setAside')} doneLabel={t('undo.removed')} icon="close" context={context} onCommit={onSetAside} />
      </div>
      <p className="text-xs leading-relaxed text-ink-700">{t(why)}</p>
    </div>
  );
}

/** A publication's link out, beside its account's name: the post itself, in a new tab. */
function OpenLink({ href, name }: { href: string; name: string }) {
  const t = useT();
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="relative grid size-6 shrink-0 place-items-center rounded-full text-brand-700 transition-colors duration-150 ease-brand after:absolute after:-inset-2 hover:bg-ink-50"
    >
      <Icon name="external" size={13} />
      <span className="sr-only">
        {t('pubstate.open')} — {name} {t('clips.clip.newTab')}
      </span>
    </a>
  );
}

/** One account's line under a group of logos: its logo, its name and its link once it has one. */
function AccountLine({ platform, name, permalink, children }: { platform: PublishingPlatform | null; name: string; permalink: string | null; children?: ReactNode }) {
  return (
    <li className="flex items-center gap-2 text-xs text-ink-700">
      {platform ? <PlatformLogo id={platform} box="size-5 shrink-0 rounded-full outline outline-1 -outline-offset-1 outline-black/10" /> : null}
      <div className="min-w-0 flex-1">
        <span dir="auto" className="align-page block truncate font-medium text-ink-900">
          {name}
        </span>
        {children}
      </div>
      {permalink ? <OpenLink href={permalink} name={name} /> : null}
    </li>
  );
}

/**
 * Where one clip went, the owner's word of 2026-12-05: never a badge for each account. The platforms it is up on are
 * their logos side by side, each half over the one before, with one check beside them; pressed, they open into each
 * account's name and the link to its post. One on its way, or held for its time, is its own small line with "Call off"
 * while it waits; one a platform refused sits under them in a soft warm frame that says why, so the eye finds the
 * problem without the card shouting. A check that arrives while the page is open is drawn in front of the person.
 */
export function ClipWent({ n, publishing }: { n: number; publishing: RunPublishingState }) {
  const t = useT();
  const { locale } = usePrefs();
  const listId = useSteadyId();
  const mayPost = can(useRole(), 'publishing.post');
  const [open, setOpen] = useState(false);
  const firstUp = useRef<number | null>(null);
  const { state } = publishing;
  const mine = state?.publications.filter((publication) => publication.clipNumber === n) ?? [];
  const up = mine.filter((publication) => publication.status === 'published');
  useEffect(() => {
    if (state && firstUp.current === null) firstUp.current = up.length;
  }, [state, up.length]);
  if (!state) return null;

  const nameOf = accountNamer(state);
  const platformOf = (publication: Publication): PublishingPlatform | null => state.accounts.find((account) => account.id === publication.accountId)?.platform ?? null;
  const platformsIn = (publications: readonly Publication[]): PublishingPlatform[] => inPlatformOrder(publications.map(platformOf).filter((platform) => platform !== null));
  const drafts = mine.filter((publication) => publication.status === 'draft');
  const waiting = mine.filter((publication) => publication.status === 'scheduled' || isMoving(publication.status));
  const failed = mine.filter((publication) => publication.status === 'failed');
  const upPlatforms = platformsIn(up);
  if (up.length + drafts.length + waiting.length + failed.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      {up.length > 0 ? (
        <div>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((now) => !now)}
            className="flex w-full items-center gap-2 rounded-in py-1 pe-1 ps-0.5 transition-colors duration-150 ease-brand hover:bg-ink-50"
          >
            <PlatformStack platforms={upPlatforms} mark="up" fresh={firstUp.current !== null && up.length > firstUp.current} />
            <span className="sr-only">{t('clips.went.up', { platforms: joinNames(upPlatforms.map(platformNameOf), locale) })}</span>
            <Icon name="chevron-down" size={13} className={cn('ms-auto shrink-0 text-ink-500 transition-transform duration-300 ease-brand', open && 'rotate-180')} />
          </button>
          <div id={listId} className="collapse-rows" data-open={open}>
            <div className="min-h-0 overflow-hidden" inert={!open}>
              <ul className="flex flex-col gap-1.5 pb-0.5 pt-1.5">
                {up.map((publication) => (
                  <AccountLine key={publication.id} platform={platformOf(publication)} name={nameOf(publication.accountId)} permalink={publication.permalink} />
                ))}
              </ul>
            </div>
          </div>
        </div>
      ) : null}

      {drafts.length + waiting.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {[...drafts, ...waiting].map((publication) => {
            const platform = platformOf(publication);
            const name = nameOf(publication.accountId);
            return (
              <AccountLine key={publication.id} platform={platform} name={name} permalink={publication.permalink}>
                {publication.status === 'scheduled' ? (
                  <WaitingLine publication={publication} name={name} mayCancel={mayPost} onCalledOff={publishing.replace} />
                ) : (
                  <span className="inline-flex items-center gap-1 text-ink-700">
                    <Icon name={publication.status === 'draft' ? 'edit' : 'clock'} size={11} className="shrink-0" />
                    {t(stateWords(publication.status, platform))}
                  </span>
                )}
              </AccountLine>
            );
          })}
        </ul>
      ) : null}

      {failed.map((publication) => {
        const platform = platformOf(publication);
        const name = nameOf(publication.accountId);
        return (
          <div key={publication.id} className="note-attention mt-0.5 flex items-start gap-2 px-2.5 py-2">
            {platform ? <PlatformLogo id={platform} box="mt-px size-5 shrink-0 rounded-full outline outline-1 -outline-offset-1 outline-black/10" /> : null}
            <div className="min-w-0 flex-1 text-xs">
              <p className="flex items-center gap-1 font-semibold text-warning-ink">
                <Icon name="alert" size={12} className="shrink-0" />
                {t('clips.went.failed', { platform: platform ? platformNameOf(platform) : name })}
              </p>
              <p dir="auto" className="align-page mt-0.5 truncate text-ink-700">
                {name}
              </p>
              <p className="mt-1 leading-relaxed text-ink-800">{t(failureWords(publication.error))}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

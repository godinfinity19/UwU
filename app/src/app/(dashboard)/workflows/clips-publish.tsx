'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';

import { inOwnClock } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { usePrefs, useT } from '@/lib/prefs';
import { shownAccountName } from '@/lib/publishing/platforms';
import type { Publication } from '@/lib/publishing/publications';
import { useWorkspace } from '@/lib/workspace/provider';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { StatusPill, type Tone } from '@/components/ui/Pill';
import type { PublicationStatus } from '@/types/db';

import { useClipsSource } from './clips-source';
import type { RunPublishing } from './publish-actions';
import { PublishDialog } from './publish/publish-dialog';

/**
 * ── A clip, published to the organisation's accounts ─────────────────────────
 *
 * Under each clip: where it went and how it stands, when one waits for its time and the way to call it off, and
 * "Publish" for a role that may (ADR-108, ADR-117). While a Reel is on its way, or one waiting has reached its
 * time, the page asks again every fifteen seconds while its tab is shown; the server moves an Instagram container
 * no faster than once a minute, as Meta asks, and the minute's scheduler moves everything when no page is open.
 */

/** How often a page with a Reel on its way asks again. */
const ADVANCE_EVERY_MS = 15_000;
/** A Facebook Reel is 3 to 90 seconds (`lib/meta/reels.ts`, which is the server's). */
const PAGE_REEL = { min: 3, max: 90 } as const;

const STATE_TONE = {
  scheduled: 'neutral',
  uploading: 'info',
  processing: 'info',
  testing: 'info',
  published: 'ok',
  draft: 'neutral',
  failed: 'bad',
  cancelled: 'muted',
} as const satisfies Record<PublicationStatus, Tone>;

const MOVING: readonly PublicationStatus[] = ['uploading', 'processing', 'testing'];

/** The words a publication's row may keep for its failure (`lib/publishing/meta-flow.ts`, `publisher.ts`). */
const KEPT_ERRORS = [
  'pub.err.expired',
  'pub.err.permission',
  'pub.err.limit',
  'pub.err.unreachable',
  'pub.err.rejected',
  'pub.err.clip',
  'pub.err.noOptions',
] as const satisfies readonly MessageKey[];

/** A row's kept error as our words; anything else reads as Meta's plain refusal. */
function failureWords(kept: string | null): (typeof KEPT_ERRORS)[number] {
  return KEPT_ERRORS.find((key) => key === kept) ?? 'pub.err.rejected';
}

/** Whether asking again can show anything new: one is moving, or one waiting has reached its time. */
function worthAsking(publications: readonly Publication[], nowMs: number): boolean {
  return publications.some(
    (publication) =>
      MOVING.includes(publication.status) ||
      (publication.status === 'scheduled' && publication.scheduledFor !== null && Date.parse(publication.scheduledFor) <= nowMs),
  );
}

export type RunPublishingState = {
  readonly state: RunPublishing | null;
  readonly reload: () => Promise<void>;
  /** the run's publications as an action answered them */
  readonly replace: (publications: readonly Publication[]) => void;
};

/** The run's accounts and publications, read again while one moves or reaches its time. */
export function useRunPublishing(runId: string): RunPublishingState {
  const { publishing } = useClipsSource();
  const mayPost = can(useRole(), 'publishing.post');
  const [state, setState] = useState<RunPublishing | null>(null);
  const latest = useRef<readonly Publication[]>([]);

  const reload = useCallback(async () => {
    const res = await publishing.read(runId);
    if (res.ok) setState(res.value);
  }, [publishing, runId]);
  const replace = useCallback((publications: readonly Publication[]) => setState((now) => (now ? { ...now, publications } : now)), []);

  useEffect(() => {
    void reload();
  }, [reload]);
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
      <div className="flex w-full flex-col gap-1.5 rounded-lg border border-ink-150 bg-white p-2">
        <p className="text-ink-800">{t('pub.cancel.confirm')}</p>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="danger" aria-disabled={pending || undefined} onClick={pending ? undefined : callOff}>
            {t('pub.cancel.yes')}
          </Button>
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

/** Where one clip went, and "Publish" for a role that may. */
export function ClipPublishing({
  runId,
  n,
  seconds,
  preview,
  publishing,
}: {
  runId: string;
  n: number;
  seconds: number | null;
  /** the clip's small copy, when its run kept one: the publish window draws a cover from it */
  preview: string | null;
  publishing: RunPublishingState;
}) {
  const t = useT();
  const mayPost = can(useRole(), 'publishing.post');
  const { view } = useWorkspace();
  const [open, setOpen] = useState(false);
  const { state } = publishing;
  if (!state) return null;
  // the accounts chosen in the setup window, kept with the run (ADR-114 #9)
  const meant = view.data.runs.find((run) => run.id === runId)?.request?.destinations ?? [];
  const fitsPageReel = seconds !== null && seconds >= PAGE_REEL.min && seconds <= PAGE_REEL.max;

  const accounts = state.accounts.filter((account) => account.status === 'connected');
  const nameOf = (id: string): string => {
    const account = state.accounts.find((candidate) => candidate.id === id);
    return account ? shownAccountName(account) : '';
  };
  const mine = state.publications.filter((publication) => publication.clipNumber === n);

  return (
    <div className="flex flex-col gap-1.5">
      {mine.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {mine.map((publication) => (
            <li key={publication.id} className="flex flex-wrap items-center gap-1.5 text-xs text-ink-700">
              <StatusPill tone={STATE_TONE[publication.status]}>{t(`pubstate.${publication.status}`)}</StatusPill>
              <bdi className="min-w-0 truncate">{nameOf(publication.accountId)}</bdi>
              {publication.permalink ? (
                <a href={publication.permalink} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">
                  {t('pubstate.open')}
                  <span className="sr-only"> — {nameOf(publication.accountId)} {t('clips.clip.newTab')}</span>
                </a>
              ) : null}
              {publication.status === 'scheduled' ? (
                <WaitingLine publication={publication} name={nameOf(publication.accountId)} mayCancel={mayPost} onCalledOff={publishing.replace} />
              ) : null}
              {publication.status === 'failed' ? <span className="w-full text-critical-ink">{t(failureWords(publication.error))}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {mayPost && accounts.length > 0 ? (
        <div className="-ms-2.5">
          <Button size="sm" variant="ghost" icon="send" onClick={() => setOpen(true)}>
            {t('clips.publish.open')}
            <span className="sr-only"> {t('clips.clip.which', { n })}</span>
          </Button>
        </div>
      ) : null}
      {mayPost && accounts.length === 0 ? (
        <Link href="/publishing" className="text-xs font-medium text-brand-700 hover:underline">
          {t('clips.publish.connect')}
        </Link>
      ) : null}
      {open ? (
        <PublishDialog
          runId={runId}
          n={n}
          seconds={seconds}
          preview={preview}
          accounts={accounts.map((account) => ({
            id: account.id,
            platform: account.platform,
            name: nameOf(account.id),
            blocked: account.platform === 'facebook' && !fitsPageReel ? 'pub.err.length' : null,
          }))}
          meant={meant}
          onClose={() => setOpen(false)}
          onSent={publishing.reload}
        />
      ) : null}
    </div>
  );
}

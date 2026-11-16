'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, useTransition } from 'react';

import type { MessageKey } from '@/lib/messages';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import { useWorkspace } from '@/lib/workspace/provider';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Field, Modal, textareaClass } from '@/components/ui/Modal';
import { StatusPill, type Tone } from '@/components/ui/Pill';
import type { PublicationStatus } from '@/types/db';

import { tickedAtOpen } from './clips-model';
import { useClipsSource } from './clips-source';
import type { RunPublishing } from './publish-actions';

/**
 * ── A clip, published to the organisation's accounts ─────────────────────────
 *
 * Under each clip: where it went and how it stands, and "Publish" for a role that may (ADR-108). The page
 * asks Meta again every fifteen seconds while a Reel is on its way and the tab is shown; the server moves an
 * Instagram container no faster than once a minute, as Meta asks.
 */

/** How often a page with a Reel on its way asks again. */
const ADVANCE_EVERY_MS = 15_000;
/** An Instagram caption holds 2,200 characters (`lib/meta/reels.ts`). */
const CAPTION_MAX = 2200;
/** A Facebook Reel is 3 to 90 seconds (`lib/meta/reels.ts`). */
const PAGE_REEL = { min: 3, max: 90 } as const;

const STATE_TONE = {
  uploading: 'info',
  processing: 'info',
  published: 'ok',
  draft: 'neutral',
  failed: 'bad',
} as const satisfies Record<PublicationStatus, Tone>;

const ON_ITS_WAY: readonly PublicationStatus[] = ['uploading', 'processing'];

/** The words a publication's row may keep for its failure (`lib/publishing/meta-flow.ts`, `publish-actions.ts`). */
const KEPT_ERRORS = [
  'pub.err.expired',
  'pub.err.permission',
  'pub.err.limit',
  'pub.err.unreachable',
  'pub.err.rejected',
  'pub.err.clip',
] as const satisfies readonly MessageKey[];

/** A row's kept error as our words; anything else reads as Meta's plain refusal. */
function failureWords(kept: string | null): (typeof KEPT_ERRORS)[number] {
  return KEPT_ERRORS.find((key) => key === kept) ?? 'pub.err.rejected';
}

/** The run's accounts and publications, and the run read again while a Reel is on its way. */
export function useRunPublishing(runId: string): { readonly state: RunPublishing | null; readonly reload: () => Promise<void> } {
  const { publishing } = useClipsSource();
  const mayPost = can(useRole(), 'publishing.post');
  const [state, setState] = useState<RunPublishing | null>(null);

  const reload = useCallback(async () => {
    const res = await publishing.read(runId);
    if (res.ok) setState(res.value);
  }, [publishing, runId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const onItsWay = state?.publications.some((publication) => ON_ITS_WAY.includes(publication.status)) ?? false;
  useEffect(() => {
    if (!onItsWay || !mayPost) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      void publishing.advance(runId).then((res) => {
        if (res.ok) setState((now) => (now ? { ...now, publications: res.value.publications } : now));
      });
    }, ADVANCE_EVERY_MS);
    return () => clearInterval(timer);
  }, [onItsWay, mayPost, publishing, runId]);

  return { state, reload };
}

/** Where one clip went, and "Publish" for a role that may. */
export function ClipPublishing({
  runId,
  n,
  seconds,
  publishing,
}: {
  runId: string;
  n: number;
  seconds: number | null;
  publishing: ReturnType<typeof useRunPublishing>;
}) {
  const t = useT();
  const mayPost = can(useRole(), 'publishing.post');
  const { view } = useWorkspace();
  const [open, setOpen] = useState(false);
  const { state } = publishing;
  if (!state) return null;
  // the accounts chosen in the setup window, kept with the run (ADR-114 #9)
  const meant = view.data.runs.find((run) => run.id === runId)?.request?.destinations ?? [];

  const accounts = state.accounts.filter((account) => account.status === 'connected');
  const nameOf = (id: string): string => {
    const account = state.accounts.find((candidate) => candidate.id === id);
    if (!account) return '';
    return account.platform === 'instagram' && account.handle ? `@${account.handle}` : account.name;
  };
  const mine = state.publications.filter((publication) => publication.clipNumber === n);

  return (
    <div className="flex flex-col gap-1.5">
      {mine.length > 0 ? (
        <ul className="flex flex-col gap-1">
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
          accounts={accounts.map((account) => ({ id: account.id, platform: account.platform, name: nameOf(account.id) }))}
          meant={meant}
          onClose={() => setOpen(false)}
          onSent={publishing.reload}
        />
      ) : null}
    </div>
  );
}

type Destination = { readonly id: string; readonly platform: 'facebook' | 'instagram'; readonly name: string };

function PublishDialog({
  runId,
  n,
  seconds,
  accounts,
  meant,
  onClose,
  onSent,
}: {
  runId: string;
  n: number;
  seconds: number | null;
  accounts: readonly Destination[];
  /** the accounts the run's clips were meant for; none for a run that named none */
  meant: readonly string[];
  onClose: () => void;
  onSent: () => Promise<void>;
}) {
  const t = useT();
  const { toast } = useWorkspace();
  const { publishing } = useClipsSource();
  const fitsPageReel = seconds !== null && seconds >= PAGE_REEL.min && seconds <= PAGE_REEL.max;
  const usable = accounts.filter((account) => account.platform !== 'facebook' || fitsPageReel);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        tickedAtOpen(
          usable.map((account) => account.id),
          meant,
        ),
      ),
  );
  const [caption, setCaption] = useState('');
  const [pending, start] = useTransition();

  const toggle = (id: string) =>
    setChosen((now) => {
      const next = new Set(now);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const send = () => {
    if (chosen.size === 0) {
      toast('bad', t('clips.publish.pickOne'));
      return;
    }
    start(async () => {
      const res = await publishing.publish({ runId, clip: n, accountIds: [...chosen], caption });
      if (!res.ok) {
        toast('bad', t(res.key, res.params));
        return;
      }
      const refused = res.value.outcomes.find((outcome) => outcome.status === 'failed' && outcome.key);
      toast(refused?.key ? 'bad' : 'ok', refused?.key ? t(refused.key) : t('clips.publish.sent'));
      await onSent();
      onClose();
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('clips.publish.title', { n })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button variant="solid" icon="send" aria-disabled={pending || undefined} onClick={pending ? undefined : send}>
            {pending ? t('clips.publish.sending') : t('clips.publish.send')}
          </Button>
        </>
      }
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-ink-800">{t('clips.publish.where')}</legend>
        {accounts.map((account) => {
          const blocked = account.platform === 'facebook' && !fitsPageReel;
          return (
            <label key={account.id} className="flex items-start gap-2.5 text-body text-ink-900">
              <input
                type="checkbox"
                className="mt-1 size-4 accent-brand-600"
                checked={chosen.has(account.id)}
                disabled={blocked}
                onChange={() => toggle(account.id)}
              />
              <span className="min-w-0">
                <span className="block text-xs font-medium text-ink-600">{t(account.platform === 'facebook' ? 'pub.account.facebook' : 'pub.account.instagram')}</span>
                <bdi className="break-words">{account.name}</bdi>
                {blocked ? <span className="block text-xs text-ink-600">{t('pub.err.length')}</span> : null}
              </span>
            </label>
          );
        })}
      </fieldset>
      <Field label={t('clips.publish.caption')} hint={t('clips.publish.captionHint')} className="mt-4">
        <textarea
          dir="auto"
          rows={5}
          maxLength={CAPTION_MAX}
          value={caption}
          onChange={(event) => setCaption(event.target.value)}
          className={textareaClass}
        />
      </Field>
      <p className="mt-2 flex items-start gap-1.5 text-xs text-ink-600">
        <Icon name="info" size={12} className="mt-[2px] shrink-0" />
        {t('clips.publish.sent')}
      </p>
    </Modal>
  );
}

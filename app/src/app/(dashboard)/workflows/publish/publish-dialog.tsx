'use client';

import { useEffect, useId, useState, useTransition } from 'react';

import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import type { SocialPlatformId } from '@/lib/publishing/platforms';
import { useWorkspace } from '@/lib/workspace/provider';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

import { tickedAtOpen } from '../clips-model';
import { useClipsSource } from '../clips-source';
import type { PublishOutcome } from '../publish-actions';

import { AUTO_COVER, CoverPicker, type CoverPick } from './cover';
import { buildRequest, defaultFacebook, defaultInstagram, type DraftAccount, type WhenDraft } from './draft';
import { FacebookAdvanced, FacebookWords } from './facebook-panel';
import { InstagramAdvanced, InstagramWords } from './instagram-panel';
import { Swap } from './motion';
import { PlatformBar, tabIdOf, viewsOf, type View } from './platform-bar';
import { ReviewStep } from './review';
import { STEPS, Stepper, type StepId } from './stepper';
import { AccountHeader, LockedView, OffNote } from './views';

/**
 * ── Publish a clip, in three steps (the owner's design of 2026-11-17, ADR-117) ──
 *
 * As YouTube's upload window: the details, then the cover, then when and what goes where, one step at a time and
 * every step one button away. Over the first two, one row of platforms; choosing one shows only its options, and its
 * switch says whether the clip goes there. The professional options are folded under "Advanced". The window comes
 * out of the button that opened it and goes back into it (`Modal`'s genie). What is typed becomes the request in
 * `draft.ts`, the covers go beside it as image files, and the server reads both again before anything is sent.
 */

/** The clock the window checks a time against moves on while it is open. */
const CLOCK_MS = 30_000;

/** What a person reads once the server answered: a refusal first, then a note, then that it went or waits. */
function answerOf(outcomes: readonly PublishOutcome[], scheduled: boolean): { tone: 'ok' | 'bad' | 'info'; key: MessageKey } {
  const refusal = outcomes.find((outcome) => outcome.status === 'failed' && outcome.key);
  if (refusal?.key) return { tone: 'bad', key: refusal.key };
  const note = outcomes.find((outcome) => outcome.key);
  if (note?.key) return { tone: 'info', key: note.key };
  return { tone: 'ok', key: scheduled ? 'pub.window.scheduled' : 'clips.publish.sent' };
}

/** The view a window opens on: the first account the clip goes to, else the first account, else a platform to come. */
function firstView(accounts: readonly DraftAccount[], chosen: readonly string[]): View {
  const going = accounts.find((account) => chosen.includes(account.id) && !account.blocked) ?? accounts[0];
  return going ? `account:${going.id}` : (viewsOf(accounts)[0] ?? 'soon:tiktok');
}

export function PublishDialog({
  runId,
  n,
  seconds,
  preview,
  accounts,
  meant,
  onClose,
  onSent,
}: {
  runId: string;
  n: number;
  seconds: number | null;
  /** the clip's small copy, when its run kept one: a frame of it can be the cover */
  preview: string | null;
  accounts: readonly DraftAccount[];
  /** the accounts the run's clips were meant for; none for a run that named none */
  meant: readonly string[];
  onClose: () => void;
  onSent: () => Promise<void>;
}) {
  const t = useT();
  const { toast } = useWorkspace();
  const { publishing } = useClipsSource();
  const panelId = useId();
  const [chosen, setChosen] = useState<readonly string[]>(() =>
    tickedAtOpen(
      accounts.filter((account) => !account.blocked).map((account) => account.id),
      meant,
    ),
  );
  const [step, setStep] = useState<StepId>('details');
  const [stepDirection, setStepDirection] = useState<1 | -1>(1);
  const [view, setView] = useState<View>(() => firstView(accounts, chosen));
  const [viewDirection, setViewDirection] = useState<1 | -1>(1);
  const [when, setWhen] = useState<WhenDraft>({ mode: 'now' });
  const [facebook, setFacebook] = useState(defaultFacebook);
  const [instagram, setInstagram] = useState(defaultInstagram);
  const [facebookCover, setFacebookCover] = useState<CoverPick>(AUTO_COVER);
  const [instagramCover, setInstagramCover] = useState<CoverPick>(AUTO_COVER);
  const [versionCovers, setVersionCovers] = useState<readonly (Blob | null)[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [pending, start] = useTransition();

  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(clock);
  }, []);

  const at = STEPS.indexOf(step);
  const views = viewsOf(accounts);
  const count = chosen.filter((id) => accounts.some((account) => account.id === id && !account.blocked)).length;
  const facebookOn = accounts.some((account) => account.platform === 'facebook' && !account.blocked && chosen.includes(account.id));
  const facebookImage = facebookCover.mode === 'auto' ? null : facebookCover.image;
  const account = accounts.find((candidate) => view === `account:${candidate.id}`);
  const soon = view.startsWith('soon:') ? (view.slice('soon:'.length) as SocialPlatformId) : null;
  const accountOn = account ? chosen.includes(account.id) && !account.blocked : false;
  const done: ReadonlySet<StepId> = new Set(STEPS.slice(0, at));

  const go = (next: StepId): void => {
    const to = STEPS.indexOf(next);
    if (to === at) return;
    setStepDirection(to > at ? 1 : -1);
    setStep(next);
  };
  const show = (next: View): void => {
    setViewDirection(views.indexOf(next) >= views.indexOf(view) ? 1 : -1);
    setView(next);
  };
  const toggle = (accountId: string, next: boolean): void =>
    setChosen((list) => (next ? [...list.filter((id) => id !== accountId), accountId] : list.filter((id) => id !== accountId)));

  const send = (): void => {
    const draft = { chosen, when, facebook, instagram: { ...instagram, coverAtMs: instagramCover.mode === 'frame' ? instagramCover.atMs : null } };
    const built = buildRequest(draft, { runId, clip: n, accounts, nowMs: Date.now(), hasCover: facebookImage !== null });
    if (!built.ok) {
      toast('bad', t(built.key, built.params));
      return;
    }
    const covers = new FormData();
    if (built.request.facebook && facebookImage) covers.set('cover', facebookImage, 'cover.jpg');
    built.request.facebook?.abTest?.versions.forEach((_, index) => {
      const image = versionCovers[index];
      if (image) covers.set(`cover-${index + 1}`, image, `cover-${index + 1}.jpg`);
    });
    start(async () => {
      const res = await publishing.publish(built.request, covers).catch(() => null);
      // no answer at all (the network, a deploy in between): the window stays open with everything typed in it, and
      // the person is told to look before sending again, since part of it may have gone
      if (res === null) {
        toast('bad', t('pub.window.noAnswer'));
        return;
      }
      if (!res.ok) {
        toast('bad', t(res.key, res.params));
        return;
      }
      const answer = answerOf(res.value.outcomes, built.request.when.mode === 'schedule');
      toast(answer.tone, t(answer.key));
      await onSent();
      onClose();
    });
  };

  /** What one account asks for in the step shown: its words and folded options, or its cover. */
  const options = (shown: DraftAccount) => {
    if (step === 'cover') {
      const cover = shown.platform === 'facebook' ? facebookCover : instagramCover;
      const setCover = shown.platform === 'facebook' ? setFacebookCover : setInstagramCover;
      return <CoverPicker platform={shown.platform} seconds={seconds} preview={preview} value={cover} onChange={setCover} />;
    }
    if (shown.platform === 'facebook') {
      return (
        <>
          <FacebookWords options={facebook} onChange={setFacebook} />
          <FacebookAdvanced
            options={facebook}
            onChange={setFacebook}
            versionCovers={versionCovers}
            onVersionCovers={setVersionCovers}
            scheduled={when.mode === 'schedule'}
          />
        </>
      );
    }
    return (
      <>
        <InstagramWords options={instagram} onChange={setInstagram} facebookWords={facebookOn ? { description: facebook.description, hashtags: facebook.hashtags } : null} />
        <InstagramAdvanced options={instagram} onChange={setInstagram} />
      </>
    );
  };

  const action = when.mode === 'schedule' ? t('pub.window.scheduleAll', { n: count }) : t('pub.window.sendAll', { n: count });
  const back = STEPS[at - 1];
  const next = STEPS[at + 1];

  return (
    <Modal
      open
      tall
      genie
      width={720}
      onClose={onClose}
      title={t('clips.publish.title', { n })}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-xs tabular-nums text-ink-600">{t('pub.step.of', { n: at + 1, total: STEPS.length })}</span>
          <div className="flex items-center gap-2">
            {back ? (
              <Button variant="ghost" onClick={() => go(back)}>
                {t('action.back')}
              </Button>
            ) : (
              <Button variant="ghost" onClick={onClose}>
                {t('action.cancel')}
              </Button>
            )}
            {next ? (
              <Button variant="ink" onClick={() => go(next)}>
                {t('pub.step.next')}
              </Button>
            ) : (
              <Button
                variant="solid"
                icon={when.mode === 'schedule' ? 'calendar' : 'send'}
                aria-disabled={pending || count === 0 || undefined}
                onClick={pending ? undefined : send}
              >
                {pending ? t('pub.window.sending') : action}
              </Button>
            )}
          </div>
        </div>
      }
    >
      {/* one height for every step, within what the window leaves (header, footer and padding take about 17rem) */}
      <div className="flex h-[min(40rem,calc(100dvh-17rem))] min-h-0 flex-col gap-5">
        <Stepper current={step} done={done} onGo={go} />
        {/* scrolls down only: a window never scrolls sideways; the 4px of padding keep the fields' focus rings */}
        <div className="relative -mx-1 min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-1 pb-1">
          {step === 'publish' ? null : (
            <div className="mb-5">
              <PlatformBar accounts={accounts} chosen={chosen} view={view} onView={show} panelId={panelId} />
            </div>
          )}
          <Swap id={step} direction={stepDirection}>
            {step === 'publish' ? (
              <ReviewStep
                accounts={accounts}
                chosen={chosen}
                facebook={facebook}
                instagram={instagram}
                covers={{ facebook: facebookCover, instagram: instagramCover }}
                when={when}
                onWhen={setWhen}
                nowMs={now}
                onFix={(accountId) => {
                  show(`account:${accountId}`);
                  go('details');
                }}
              />
            ) : (
              <div id={panelId} role="tabpanel" aria-labelledby={tabIdOf(panelId, view)} className="relative min-w-0">
                <Swap id={view} direction={viewDirection}>
                  {account ? (
                    <div className="flex flex-col gap-5">
                      <AccountHeader account={account} on={accountOn} onToggle={(on) => toggle(account.id, on)} />
                      {accountOn ? options(account) : <OffNote />}
                    </div>
                  ) : soon ? (
                    <LockedView platform={soon} />
                  ) : null}
                </Swap>
              </div>
            )}
          </Swap>
        </div>
      </div>
    </Modal>
  );
}

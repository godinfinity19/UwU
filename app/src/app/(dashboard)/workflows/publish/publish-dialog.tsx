'use client';

import { useEffect, useId, useState, useTransition, type ReactNode } from 'react';

import type { MessageKey } from '@/lib/messages';
import { usePrefs, useT } from '@/lib/prefs';
import type { SocialPlatformId } from '@/lib/publishing/platforms';
import { useWorkspace } from '@/lib/workspace/provider';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

import { tickedAtOpen } from '../clips-model';
import { useClipsSource } from '../clips-source';
import type { PublishOutcome } from '../publish-actions';

import { useAccountReads } from './account-reads';
import { AUTO_COVER, CoverNote, CoverPicker, firstCover, type CoverPick } from './cover';
import {
  buildRequest,
  defaultFacebook,
  defaultInstagram,
  defaultPinterest,
  defaultSnapchat,
  defaultTikTok,
  defaultX,
  defaultYouTube,
  tiktokProblem,
  type DraftAccount,
  type WhenDraft,
} from './draft';
import { FacebookAdvanced, FacebookWords } from './facebook-panel';
import { InstagramAdvanced, InstagramWords } from './instagram-panel';
import { Swap } from './motion';
import { withBoards } from './pinterest-boards';
import { PinterestAdvanced, PinterestWords } from './pinterest-panel';
import { PlatformBar, tabIdOf, viewsOf, type View } from './platform-bar';
import { ReviewStep } from './review';
import { SnapchatAdvanced, SnapchatWords } from './snapchat-panel';
import { STEPS, Stepper, type StepId } from './stepper';
import { useCreators, withCreator } from './tiktok-creator';
import { TikTokAdvanced, TikTokWords } from './tiktok-panel';
import { AccountHeader, LockedView, OffNote } from './views';
import { XAdvanced, XWords } from './x-panel';
import { YouTubeAdvanced, YouTubeWords } from './youtube-panel';

/**
 * ── Publish a clip, in three steps (the owner's design of 2026-11-17, ADR-117…ADR-120) ──
 *
 * As YouTube's upload window: the details, then the cover, then when and what goes where, one step at a time and
 * every step one button away. Over the first two, one row of platforms; choosing one shows only its options, and its
 * switch says whether the clip goes there. The professional options are folded under "Advanced". The window comes
 * out of the button that opened it and goes back into it (`Modal`'s genie). What is typed becomes the request in
 * `draft.ts`, the covers go beside it as image files, and the server reads both again before anything is sent. A
 * TikTok account's settings are read as the window opens (`tiktok-creator.ts`), as TikTok's guidelines ask.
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
  // no tab at all (no account, every platform built): the panel shows nothing
  return going ? `account:${going.id}` : (viewsOf(accounts)[0] ?? 'account:');
}

export function PublishDialog({
  runId,
  n,
  seconds,
  preview,
  accounts: given,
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
  const { locale } = usePrefs();
  const { toast } = useWorkspace();
  const { publishing } = useClipsSource();
  const panelId = useId();
  const creatorOf = useCreators(given, publishing.creator);
  const boardsOf = useAccountReads(given, 'pinterest', publishing.boards);
  // a TikTok account whose settings say the clip cannot go there, or a Pinterest account whose boards could not be
  // read, is offered as blocked, with why
  const accounts = given.map((account) => withBoards(withCreator(account, creatorOf(account.id), seconds), boardsOf(account.id)));
  const [chosen, setChosen] = useState<readonly string[]>(() =>
    tickedAtOpen(
      given.filter((account) => !account.blocked).map((account) => account.id),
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
  const [youtube, setYouTube] = useState(defaultYouTube);
  const [tiktok, setTikTok] = useState(defaultTikTok);
  const [snapchat, setSnapchat] = useState(() => defaultSnapchat(locale));
  const [x, setX] = useState(defaultX);
  const [pinterest, setPinterest] = useState(defaultPinterest);
  const [pinterestCover, setPinterestCover] = useState<CoverPick>(() => firstCover('pinterest', preview));
  const [facebookCover, setFacebookCover] = useState<CoverPick>(AUTO_COVER);
  const [instagramCover, setInstagramCover] = useState<CoverPick>(AUTO_COVER);
  const [tiktokCover, setTikTokCover] = useState<CoverPick>(AUTO_COVER);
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
  const isOn = (platform: DraftAccount['platform']): boolean => accounts.some((account) => account.platform === platform && !account.blocked && chosen.includes(account.id));
  const facebookOn = isOn('facebook');
  // TikTok's guidelines: the press is not offered while a post's disclosure, visibility or words cannot be sent
  const tiktokStop = isOn('tiktok') ? tiktokProblem(tiktok) : null;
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
    const momentOf = (cover: CoverPick): number | null => (cover.mode === 'frame' ? cover.atMs : null);
    const draft = {
      chosen,
      when,
      facebook,
      instagram: { ...instagram, coverAtMs: momentOf(instagramCover) },
      youtube,
      tiktok: { ...tiktok, coverAtMs: momentOf(tiktokCover) },
      snapchat,
      x,
      pinterest,
    };
    const pinImage = pinterestCover.mode === 'auto' ? null : pinterestCover.image;
    const built = buildRequest(draft, { runId, clip: n, accounts, nowMs: Date.now(), hasCover: facebookImage !== null, hasPinterestCover: pinImage !== null });
    if (!built.ok) {
      toast('bad', t(built.key, built.params));
      return;
    }
    const covers = new FormData();
    if (built.request.facebook && facebookImage) covers.set('cover', facebookImage, 'cover.jpg');
    if (built.request.pinterest && pinImage) covers.set('cover-pinterest', pinImage, 'cover-pinterest.jpg');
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

  /** Each platform's cover in the cover step: one it takes from this window, or what it does itself for now. */
  const covers = {
    facebook: <CoverPicker platform="facebook" seconds={seconds} preview={preview} value={facebookCover} onChange={setFacebookCover} />,
    instagram: <CoverPicker platform="instagram" seconds={seconds} preview={preview} value={instagramCover} onChange={setInstagramCover} />,
    tiktok: <CoverPicker platform="tiktok" seconds={seconds} preview={preview} value={tiktokCover} onChange={setTikTokCover} />,
    youtube: <CoverNote platform="youtube" />,
    snapchat: <CoverNote platform="snapchat" />,
    x: <CoverNote platform="x" />,
    pinterest: <CoverPicker platform="pinterest" seconds={seconds} preview={preview} value={pinterestCover} onChange={setPinterestCover} />,
  } satisfies Record<DraftAccount['platform'], ReactNode>;

  /** What one account asks for in the step shown: its words and folded options, or its cover. */
  const options = (shown: DraftAccount): ReactNode => {
    if (step === 'cover') return covers[shown.platform];
    const panels: Record<DraftAccount['platform'], () => ReactNode> = {
      facebook: () => (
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
      ),
      instagram: () => (
        <>
          <InstagramWords options={instagram} onChange={setInstagram} facebookWords={facebookOn ? { description: facebook.description, hashtags: facebook.hashtags } : null} />
          <InstagramAdvanced options={instagram} onChange={setInstagram} />
        </>
      ),
      youtube: () => (
        <>
          <YouTubeWords options={youtube} onChange={setYouTube} scheduled={when.mode === 'schedule'} />
          <YouTubeAdvanced options={youtube} onChange={setYouTube} />
        </>
      ),
      tiktok: () => (
        <>
          <TikTokWords options={tiktok} onChange={setTikTok} creator={creatorOf(shown.id)} />
          <TikTokAdvanced options={tiktok} onChange={setTikTok} />
        </>
      ),
      snapchat: () => (
        <>
          <SnapchatWords options={snapchat} onChange={setSnapchat} />
          <SnapchatAdvanced options={snapchat} onChange={setSnapchat} />
        </>
      ),
      x: () => (
        <>
          <XWords options={x} onChange={setX} />
          <XAdvanced options={x} onChange={setX} />
        </>
      ),
      pinterest: () => (
        <>
          <PinterestWords options={pinterest} onChange={setPinterest} board={{ accountId: shown.id, boards: boardsOf(shown.id) }} />
          <PinterestAdvanced options={pinterest} onChange={setPinterest} />
        </>
      ),
    };
    return panels[shown.platform]();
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
          {!next && tiktokStop ? (
            <span role="status" className="min-w-0 text-xs font-medium text-critical-ink">
              {t(tiktokStop.key, tiktokStop.params)}
            </span>
          ) : (
            <span className="text-xs tabular-nums text-ink-600">{t('pub.step.of', { n: at + 1, total: STEPS.length })}</span>
          )}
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
                aria-disabled={pending || count === 0 || tiktokStop !== null || undefined}
                onClick={pending || tiktokStop ? undefined : send}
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
                youtube={youtube}
                tiktok={tiktok}
                snapchat={snapchat}
                x={x}
                pinterest={pinterest}
                covers={{ facebook: facebookCover, instagram: instagramCover, tiktok: tiktokCover, pinterest: pinterestCover }}
                preview={preview}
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

'use client';

import { motion } from 'framer-motion';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { ok, type ActionResult } from '@/lib/action-result';
import { withTranslation, withWords } from '@/lib/editor/apply';
import type { ClipWords } from '@/lib/editor/words';
import { SPRING } from '@/lib/motion';
import { usePrefs, useT } from '@/lib/prefs';
import type { MentionSuggestion } from '@/lib/publishing/mention-handles';
import { facebookDoor } from '@/lib/publishing/options/compose';
import { COVERS_PER_REQUEST_MAX } from '@/lib/publishing/options/limits';
import type { PublishRequest } from '@/lib/publishing/options/types';
import type { SocialPlatformId } from '@/lib/publishing/platforms';
import type { Publication } from '@/lib/publishing/publications';
import { useSteadyId } from '@/lib/steady-id';
import { useWorkspace } from '@/lib/workspace/provider';
import { Button } from '@/components/ui/Button';
import { HoldButton } from '@/components/ui/HoldButton';
import { MentionContext } from '@/components/ui/MentionMenu';
import { Modal } from '@/components/ui/Modal';
import type { PublishingPlatform } from '@/types/db';

import { notHolding, tickedAtOpen } from '../clips-model';
import { useClipsSource } from '../clips-source';

import { factOf, useAccountFacts } from './account-reads';
import { useCinematic, useEditorReady } from './cinematic';
import { ClipPreview, type PreviewHandle, type PreviewOverlay } from './clip-preview';
import { CoverStep } from './cover';
import { momentOf, pictureFor, resolveCover, type CoverPlatform, type Covers } from './cover-model';
import { useObjectUrl } from './object-url';
import { Destinations, firstView, tabIdOf, viewsOf, type View } from './destinations';
import {
  buildRequest,
  defaultFacebook,
  defaultInstagram,
  defaultPinterest,
  defaultSnapchat,
  defaultTikTok,
  defaultVimeo,
  defaultX,
  defaultYouTube,
  finishedInApp,
  tiktokProblem,
  type DraftAccount,
  type WhenDraft,
} from './draft';
import { FacebookAdvanced, FacebookWords } from './facebook-panel';
import { InstagramAdvanced, InstagramWords } from './instagram-panel';
import { Swap } from './motion';
import { withBoards, type BoardsRead } from './pinterest-boards';
import { PinterestAdvanced, PinterestWords } from './pinterest-panel';
import { postWords, type PostDrafts } from './post-words';
import { ReviewStep } from './review';
import { PreviewColumn } from './preview-column';
import { sendInBrowser } from './send-in-browser';
import { inSends, pressGate, sentOf, type Send } from './send-model';
import { SEND_MARK_ID, SendOverlay, type Sending } from './send-progress';
import { SnapchatAdvanced, SnapchatWords } from './snapchat-panel';
import { STEPS, Stepper, type StepId } from './stepper';
import { creatorStateOf, withCreator, type CreatorState } from './tiktok-creator';
import { TikTokAdvanced, TikTokWords } from './tiktok-panel';
import { AccountHeader, LockedView, OffNote } from './views';
import { VimeoAdvanced, VimeoWords } from './vimeo-panel';
import { viewsAllowed, withVimeoViews, type VimeoViewsRead } from './vimeo-views';
import { useJoinedAccounts, useReadOnReturn } from './window-hooks';
import { WriterBar } from './writer';
import { XAdvanced, XWords } from './x-panel';
import type { LanguagesRead, TranslationWriter } from './youtube-languages';
import { YouTubeAdvanced, YouTubeWords, type CategoriesRead } from './youtube-panel';

/**
 * ── Publish a clip, in three steps (the owner's designs of 2026-11-17 and 2026-11-18, ADR-117…ADR-122) ──
 *
 * As YouTube's upload window: the details, then the cover, then when and what goes where, one step at a time and
 * every step one button away. The clip stands beside every step, as it will be posted, with the words of the account
 * shown laid over it (`clip-preview.tsx`). Where it goes is one row of faces and one "Connect" (`destinations.tsx`);
 * choosing a face shows only its options, and its switch says whether the clip goes there. The cover is the clip's,
 * chosen once, with a different one for a platform folded under "A cover of its own" (`cover.tsx`). The window is as
 * tall as the step it shows. It comes out of the button that opened it and goes back into it (`Modal`'s genie).
 *
 * What is typed becomes the request in `draft.ts`, and the window sends it one account at a time (`send-model.ts`),
 * so each answers on its own and the sending is shown as it is (`send-progress.tsx`): the covers go beside the
 * requests of the platforms that take a picture, and the server reads everything again before anything is sent. A
 * TikTok account's settings are read as the window opens (`tiktok-creator.ts`), as TikTok's guidelines ask.
 */

/** The clock the window checks a time against moves on while it is open. */
const CLOCK_MS = 30_000;

/** The platforms a cover is sent to as a picture, each under its own name in the form beside its request. */
const PICTURE_FIELD = { facebook: 'cover', pinterest: 'cover-pinterest', instagram: 'cover-instagram', youtube: 'cover-youtube' } as const satisfies Partial<
  Record<CoverPlatform, string>
>;
type PicturePlatform = keyof typeof PICTURE_FIELD;
const PICTURE_PLATFORMS = Object.keys(PICTURE_FIELD) as PicturePlatform[];
const isPicturePlatform = (platform: PublishingPlatform): platform is PicturePlatform => Object.hasOwn(PICTURE_FIELD, platform);

export function PublishDialog({
  runId,
  n,
  seconds,
  preview,
  poster,
  accounts: given,
  meant,
  publications,
  covers,
  onCovers,
  startAt = 'details',
  draft: fromDraft = null,
  onClose,
  onSent,
}: {
  /**
   * the clip's draft, when the window opens from it (ADR-143): the accounts and each platform's fields start as the
   * pipeline prepared them, and every request sent names it, so it leaves the card once an account takes the clip
   */
  draft?: { readonly id: string; readonly request: PublishRequest } | null;
  runId: string;
  n: number;
  seconds: number | null;
  /** the clip's small copy, when its run kept one: it is played here, and a frame of it can be the cover */
  preview: string | null;
  /** the clip's still: what the window shows of a clip that kept no small copy */
  poster: string;
  accounts: readonly DraftAccount[];
  /** the accounts the run's clips were meant for; none for a run that named none */
  meant: readonly string[];
  /** this clip's publications, as the page last read them */
  publications: readonly Publication[];
  /** the clip's cover, kept by the page that opened the window so it stays with the clip between two openings */
  covers: Covers;
  onCovers: (next: Covers) => void;
  /** the step the window opens on: a clip's cover is one press away from its card */
  startAt?: StepId;
  onClose: () => void;
  /** reads the run's accounts and publications again */
  onSent: () => Promise<void>;
}) {
  const t = useT();
  const { locale } = usePrefs();
  const { toast } = useWorkspace();
  const { publishing, editor } = useClipsSource();
  const panelId = useSteadyId();
  const holdHintId = useSteadyId();
  const handle = useRef<PreviewHandle | null>(null);
  const gate = useRef(pressGate());
  // a clip a Reel refuses goes to a Page as a video, which takes none of the Reel's own switches (PRD-37)
  const pageVideo = facebookDoor(seconds) === 'video';
  // every account's settings, boards, plan and lists arrive in one request, and each panel takes its own part (ADR-155)
  const factsOf = useAccountFacts(given, publishing.facts);
  const creatorOf = (accountId: string): CreatorState => creatorStateOf(factsOf(accountId));
  const boardsOf = (accountId: string): BoardsRead => factOf(factsOf(accountId), 'pinterest', (facts) => facts.boards);
  const vimeoViewsOf = (accountId: string): VimeoViewsRead => factOf(factsOf(accountId), 'vimeo', (facts) => facts.views);
  // a category is a choice, never a need: a list that could not be read leaves the channel's default (ADR-153)
  const categoriesOf = (accountId: string): CategoriesRead => factOf(factsOf(accountId), 'youtube', (facts) => facts.categories);
  const languagesOf = (accountId: string): LanguagesRead => factOf(factsOf(accountId), 'youtube', (facts) => facts.languages);
  const mentions = useMentions(publishing.mentions);
  // a TikTok account whose settings say the clip cannot go there, or a Pinterest or Vimeo account whose boards or plan
  // could not be read, is offered as blocked, with why
  const accounts = given.map((account) =>
    withVimeoViews(withBoards(withCreator(account, creatorOf(account.id), seconds), boardsOf(account.id)), vimeoViewsOf(account.id)),
  );
  const seed = fromDraft?.request ?? null;
  const [chosen, setChosen] = useState<readonly string[]>(() =>
    tickedAtOpen(
      notHolding(
        given.filter((account) => !account.blocked).map((account) => account.id),
        publications,
      ),
      seed ? seed.accountIds : meant,
    ),
  );
  const [step, setStep] = useState<StepId>(startAt);
  const [stepDirection, setStepDirection] = useState<1 | -1>(1);
  const [view, setView] = useState<View>(() => firstView(accounts, chosen));
  const [viewDirection, setViewDirection] = useState<1 | -1>(1);
  const [when, setWhen] = useState<WhenDraft>({ mode: 'now' });
  // a draft's fields as the pipeline prepared them; every platform it did not prepare starts as the window starts it
  const [facebook, setFacebook] = useState(() => seed?.facebook ?? defaultFacebook());
  const [instagram, setInstagram] = useState(() => seed?.instagram ?? defaultInstagram());
  const [youtube, setYouTube] = useState(() => seed?.youtube ?? defaultYouTube());
  const [tiktok, setTikTok] = useState(() => (seed?.tiktok ? { ...seed.tiktok, disclose: false } : defaultTikTok()));
  const [snapchat, setSnapchat] = useState(() => seed?.snapchat ?? defaultSnapchat(locale));
  const [x, setX] = useState(() => seed?.x ?? defaultX());
  const [pinterest, setPinterest] = useState(() => seed?.pinterest ?? defaultPinterest());
  const [vimeo, setVimeo] = useState(() => seed?.vimeo ?? defaultVimeo());
  const [versionCovers, setVersionCovers] = useState<readonly (Blob | null)[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [sending, setSending] = useState<Sending | null>(null);
  const paintReady = useEditorReady();
  const cinematic = useCinematic({ runId, clip: n, preview: handle, covers, onCovers });

  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(clock);
  }, []);

  // an account connected in another tab is read as the person comes back, and takes its place in the row
  useReadOnReturn(onSent);
  useJoinedAccounts(
    given,
    useCallback(
      (joined: DraftAccount) => {
        setView(`account:${joined.id}`);
        toast('info', t('pub.connect.joined', { name: joined.name }));
      },
      [t, toast],
    ),
  );

  const hasPreview = preview !== null;
  const at = STEPS.indexOf(step);
  const views = viewsOf(accounts);
  const count = chosen.filter((id) => accounts.some((account) => account.id === id && !account.blocked)).length;
  const isOn = (platform: DraftAccount['platform']): boolean => accounts.some((account) => account.platform === platform && !account.blocked && chosen.includes(account.id));
  const facebookOn = isOn('facebook');
  // TikTok's guidelines: the press is not offered while a post's disclosure, visibility or words cannot be sent
  const tiktokStop = isOn('tiktok') ? tiktokProblem(tiktok) : null;
  const account = accounts.find((candidate) => view === `account:${candidate.id}`);
  const soon = view.startsWith('soon:') ? (view.slice('soon:'.length) as SocialPlatformId) : null;
  const accountOn = account ? chosen.includes(account.id) && !account.blocked : false;
  const done: ReadonlySet<StepId> = new Set(STEPS.slice(0, at));
  const going = accounts.filter((candidate) => chosen.includes(candidate.id) && !candidate.blocked);
  const drafts: PostDrafts = { facebook, instagram, youtube, tiktok, snapchat, x, pinterest, vimeo };
  // the privacy views every Vimeo account turned on allows: Unlisted is for paid plans
  const vimeoViews = viewsAllowed(going.filter((candidate) => candidate.platform === 'vimeo').map((candidate) => vimeoViewsOf(candidate.id)));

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

  /** Each picture a platform is sent: the one ready, or a frame drawn now from the window's one video. */
  const picturesToSend = async (): Promise<Record<PicturePlatform, Blob | null>> => {
    const pictures: Record<PicturePlatform, Blob | null> = { facebook: null, pinterest: null, instagram: null, youtube: null };
    for (const platform of PICTURE_PLATFORMS) {
      if (!isOn(platform)) continue;
      const picture = pictureFor(platform, covers, hasPreview);
      if (picture !== 'draw') {
        pictures[platform] = picture;
        continue;
      }
      const { pick } = resolveCover(platform, covers, hasPreview);
      pictures[platform] = pick.mode === 'frame' ? ((await handle.current?.frameAt(pick.atMs / 1000)) ?? null) : null;
    }
    return pictures;
  };

  const sendClip = async (): Promise<void> => {
    if (sending) return;
    const pictures = await picturesToSend();
    const draft = {
      chosen,
      when,
      facebook,
      instagram: { ...instagram, coverAtMs: momentOf('instagram', covers, hasPreview) },
      youtube,
      tiktok: { ...tiktok, coverAtMs: momentOf('tiktok', covers, hasPreview) },
      snapchat,
      x,
      pinterest,
      vimeo: { ...vimeo, coverAtMs: momentOf('vimeo', covers, hasPreview) },
    };
    const built = buildRequest(draft, {
      runId,
      clip: n,
      accounts,
      nowMs: Date.now(),
      hasCover: pictures.facebook !== null,
      hasPinterestCover: pictures.pinterest !== null,
      vimeoViews,
      pageVideo,
    });
    if (!built.ok) {
      toast('bad', t(built.key, built.params));
      return;
    }
    // a Reel's test versions' covers go with a request that holds a Page
    const versionPictures = (built.request.facebook?.abTest?.versions ?? []).filter((_, index) => versionCovers[index]).length;
    /** How many covers a request for these platforms carries: each picture platform's own, and a Reel's versions'. */
    const coversFor = (platforms: ReadonlySet<PublishingPlatform>): number =>
      [...platforms].filter((platform) => isPicturePlatform(platform) && pictures[platform] !== null).length + (platforms.has('facebook') ? versionPictures : 0);
    /** The pictures that go beside one request: each of its platforms' cover, and a Reel's test versions' covers. */
    const formOf = (send: Send): FormData | undefined => {
      const form = new FormData();
      for (const platform of new Set(send.accounts.map((account) => account.platform))) {
        const picture = isPicturePlatform(platform) ? pictures[platform] : null;
        if (picture && isPicturePlatform(platform)) form.set(PICTURE_FIELD[platform], picture, `${PICTURE_FIELD[platform]}.jpg`);
      }
      send.request.facebook?.abTest?.versions.forEach((_, index) => {
        const image = versionCovers[index];
        if (image) form.set(`cover-${index + 1}`, image, `cover-${index + 1}.jpg`);
      });
      return [...form.keys()].length > 0 ? form : undefined;
    };

    const sends = inSends(built.request, accounts, { fits: (platforms) => coversFor(platforms) <= COVERS_PER_REQUEST_MAX });
    setSending({
      rows: sends.flatMap((send) => send.accounts.map((account) => ({ account, sent: null }))),
      at: 0,
      scheduled: built.request.when.mode === 'schedule',
    });
    // the page carries the sending, a request after another: this window may be closed, but leaving the page
    // before the last account has answered would leave the rest unsent, so the browser asks first
    const askBeforeLeaving = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener('beforeunload', askBeforeLeaving);
    try {
      let answered = 0;
      for (const send of sends) {
        setSending((state) => (state ? { ...state, flight: send.accounts.length } : state));
        // a request that got no answer at all is sent again, twice: the server takes a clip once per account. Still
        // none: each of its lines says to look before sending again, or to reload after a deploy in between (BUG-59)
        const form = formOf(send);
        const answer = await sendInBrowser(() => publishing.publish(send.request, form, fromDraft?.id), send.accounts.length, form);
        answered += send.accounts.length;
        const at = answered;
        const inSend = new Set(send.accounts.map((account) => account.id));
        setSending((state) =>
          state ? { ...state, at, rows: state.rows.map((row) => (inSend.has(row.account.id) ? { ...row, sent: sentOf(answer, row.account.id) } : row)) } : state,
        );
        // the page reads the run again after each answer, so the clip's card and this window say the same
        void onSent();
      }
    } finally {
      window.removeEventListener('beforeunload', askBeforeLeaving);
    }
  };
  // a second press while the first is still drawing the cover or sending is ignored: the clip goes once
  const send = (): Promise<void> => gate.current.run(sendClip);

  // a YouTube language's words written by the writer, laid in by the window as the state stands when they come back
  const writeTranslation: TranslationWriter | null =
    paintReady && editor
      ? async (language) => {
          const answer = await editor.write(runId, n, ['youtube'], language);
          if (!answer.ok) return answer;
          const words = answer.value.words.youtube;
          if (words) setYouTube((options) => withTranslation(options, language, words));
          return ok({ held: words ? null : (answer.value.held.youtube ?? 'empty') });
        }
      : null;

  /** What one account asks for in the details step: its words and its folded options. */
  const options = (shown: DraftAccount): ReactNode => {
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
            pageVideo={pageVideo}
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
          <YouTubeAdvanced options={youtube} onChange={setYouTube} categories={categoriesOf(shown.id)} languages={languagesOf(shown.id)} writer={writeTranslation} />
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
      vimeo: () => (
        <>
          <VimeoWords options={vimeo} onChange={setVimeo} scheduled={when.mode === 'schedule'} views={vimeoViews} />
          <VimeoAdvanced options={vimeo} onChange={setVimeo} />
        </>
      ),
    };
    return panels[shown.platform]();
  };

  // the platforms the writer is asked for: the ones turned on that take words this time (a draft finished in its own
  // app and a Story take none)
  const wordless: readonly PublishingPlatform[] = [...finishedInApp(drafts), ...(snapchat.kind === 'story' ? (['snapchat'] as const) : [])];
  const worded = [...new Set(going.map((candidate) => candidate.platform))].filter((platform) => !wordless.includes(platform));
  /** The writer's words laid into the fields a person types in: only the words, everything else as it was chosen. */
  const layWritten = (written: ClipWords): void => {
    const { facebook: forFacebook, instagram: forInstagram, youtube: forYouTube, tiktok: forTikTok } = written;
    const { snapchat: forSnapchat, x: forX, pinterest: forPinterest, vimeo: forVimeo } = written;
    if (forFacebook) setFacebook((options) => withWords('facebook', options, forFacebook));
    if (forInstagram) setInstagram((options) => withWords('instagram', options, forInstagram));
    if (forYouTube) setYouTube((options) => withWords('youtube', options, forYouTube));
    if (forTikTok) setTikTok((options) => withWords('tiktok', options, forTikTok));
    if (forSnapchat) setSnapchat((options) => withWords('snapchat', options, forSnapchat));
    if (forX) setX((options) => withWords('x', options, forX));
    if (forPinterest) setPinterest((options) => withWords('pinterest', options, forPinterest));
    if (forVimeo) setVimeo((options) => withWords('vimeo', options, forVimeo));
  };

  // the words laid over the clip: the account shown in the details, the first one the clip goes to at the last step
  const shownWith = step === 'details' ? (account && accountOn ? account : null) : step === 'publish' ? (going[0] ?? null) : null;
  const overlay: PreviewOverlay | null = shownWith ? { platform: shownWith.platform, name: shownWith.name, ...postWords(shownWith.platform, drafts) } : null;
  const shownPicture = covers.shared.mode === 'upload' || covers.shared.mode === 'cinematic' ? covers.shared.image : null;
  const picture = useObjectUrl(step === 'cover' ? shownPicture : null);
  // a cinematic cover asked for and still being made goes with the clip, so the clip waits for it
  const making = covers.shared.mode === 'cinematic' && cinematic.busy;

  const action = when.mode === 'schedule' ? t('pub.window.scheduleAll', { n: count }) : t('pub.window.sendAll', { n: count });
  const back = STEPS[at - 1];
  const next = STEPS[at + 1];
  const held = count === 0 || tiktokStop !== null || making;

  return (
    <Modal
      open
      tall
      fit
      genie
      width={1040}
      onClose={onClose}
      title={t('clips.publish.title', { n })}
      bar={<Stepper current={step} done={done} onGo={go} />}
      aside={
        // the post as it will show stands beside every step
        <PreviewColumn>
          <ClipPreview
            ref={handle}
            src={preview}
            poster={poster}
            seconds={seconds}
            overlay={overlay}
            picture={picture}
            badge={step === 'cover' && covers.shared.mode !== 'auto' ? t('pub.preview.cover') : undefined}
          />
        </PreviewColumn>
      }
      overlay={sending ? <SendOverlay n={n} sending={sending} publications={publications} onClose={onClose} onBack={() => setSending(null)} /> : undefined}
      footer={
        // on a phone a sentence beside the buttons takes a line of its own above them, and the buttons keep theirs
        <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {!next && tiktokStop ? (
            <span role="status" className="min-w-0 text-xs font-medium text-critical-ink max-sm:w-full">
              {t(tiktokStop.key, tiktokStop.params)}
            </span>
          ) : !next && making ? (
            <span role="status" className="min-w-0 text-xs font-medium text-ink-700 max-sm:w-full">
              {t('pub.cover.cine.busy')}
            </span>
          ) : !next && !held ? (
            // the last step's one action is held, not clicked (ADR-124): said where it is done
            <span id={holdHintId} className="min-w-0 text-xs font-medium text-ink-700 max-sm:w-full">
              {t('pub.hold.hint')}
            </span>
          ) : (
            <span className="text-xs tabular-nums text-ink-600">{t('pub.step.of', { n: at + 1, total: STEPS.length })}</span>
          )}
          <div className="ms-auto flex shrink-0 items-center gap-2">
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
              <Button variant="solid" onClick={() => go(next)}>
                {t('pub.step.next')}
              </Button>
            ) : sending ? null : (
              // the button and the sending's mark are one element: pressed, it leaves here and becomes the mark
              <motion.div layoutId={SEND_MARK_ID} transition={SPRING.morph} style={{ borderRadius: 999 }} className="inline-flex">
                <HoldButton
                  label={action}
                  icon={when.mode === 'schedule' ? 'calendar' : 'send'}
                  disabled={held}
                  describedBy={held ? undefined : holdHintId}
                  onConfirm={() => void send()}
                />
              </motion.div>
            )}
          </div>
        </div>
      }
    >
      <MentionContext.Provider value={mentions}>
        <div className="relative min-w-0">
          <Swap id={step} direction={stepDirection}>
            {step === 'publish' ? (
              <ReviewStep
                accounts={accounts}
                chosen={chosen}
                drafts={drafts}
                vimeoViews={vimeoViews}
                covers={covers}
                hasPreview={hasPreview}
                when={when}
                onWhen={setWhen}
                nowMs={now}
                onFix={(accountId) => {
                  show(`account:${accountId}`);
                  go('details');
                }}
                pageVideo={pageVideo}
              />
            ) : step === 'cover' ? (
              <CoverStep
                accounts={going}
                covers={covers}
                onCovers={onCovers}
                seconds={seconds}
                hasPreview={hasPreview}
                preview={handle}
                inApp={finishedInApp(drafts)}
                cinematic={paintReady && hasPreview ? cinematic : null}
              />
            ) : (
              <div className="flex flex-col gap-5">
                <Destinations accounts={accounts} chosen={chosen} view={view} onView={show} panelId={panelId} />
                <WriterBar runId={runId} clip={n} platforms={worded} onWritten={layWritten} />
                <div
                  id={panelId}
                  role={account ? 'tabpanel' : 'group'}
                  aria-labelledby={account ? tabIdOf(panelId, view) : undefined}
                  className="relative min-w-0"
                >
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
              </div>
            )}
          </Swap>
        </div>
      </MentionContext.Provider>
    </Modal>
  );
}

/**
 * The accounts the window's captions may mention, read once as it opens (`readMentions`, ADR-124): none until they
 * arrive, and none if they cannot be read, which turns the picker off and leaves the fields as they were.
 */
function useMentions(read: (() => Promise<ActionResult<{ suggestions: readonly MentionSuggestion[] }>>) | undefined): readonly MentionSuggestion[] {
  const [suggestions, setSuggestions] = useState<readonly MentionSuggestion[]>([]);
  useEffect(() => {
    if (!read) return;
    let live = true;
    read()
      .then((answer) => {
        if (live && answer.ok) setSuggestions(answer.value.suggestions);
      })
      .catch(() => {
        // the suggestions never arrived: the captions work as they did, without them
      });
    return () => {
      live = false;
    };
  }, [read]);
  return suggestions;
}

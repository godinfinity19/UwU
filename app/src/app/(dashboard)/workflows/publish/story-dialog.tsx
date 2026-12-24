'use client';

import { motion } from 'framer-motion';
import { useCallback, useEffect, useRef, useState } from 'react';

import { SPRING } from '@/lib/motion';
import { useT } from '@/lib/prefs';
import type { Publication } from '@/lib/publishing/publications';
import { useSteadyId } from '@/lib/steady-id';
import { STORY_PLATFORMS } from '@/lib/templates/content-repost/stories';
import { useWorkspace } from '@/lib/workspace/provider';
import { Button } from '@/components/ui/Button';
import { HoldButton } from '@/components/ui/HoldButton';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';

import { tickedAtOpen } from '../clips-model';
import { useClipsSource } from '../clips-source';

import { ClipPreview, type PreviewOverlay } from './clip-preview';
import { Destinations, firstView, tabIdOf, viewsOf, type View } from './destinations';
import type { DraftAccount, WhenDraft } from './draft';
import { Swap } from './motion';
import { PreviewColumn } from './preview-column';
import { sendInBrowser } from './send-in-browser';
import { inSends, pressGate, sentOf } from './send-model';
import { SEND_MARK_ID, SendOverlay, type Sending } from './send-progress';
import { STORY_STEPS, Stepper, type StepId } from './stepper';
import { buildStoryRequests, DEFAULT_GAP, defaultStory, isStoryPlatform, timelineOf, type GapDraft } from './story-model';
import { StoryPanel } from './story-panel';
import { StoryReviewStep } from './story-review';
import { AccountHeader, OffNote } from './views';
import { useJoinedAccounts, useReadOnReturn } from './window-hooks';

/**
 * ── A stories run's clips, published as stories (StoryX, ADR-141) ────────────
 *
 * The clip window's sibling: the same row of faces, the same press held until it fills, the same sending in front of
 * the person, but two steps, since a story takes no words and no cover. Opened from one story's card it publishes that
 * story, now or at a time chosen by hand; opened as "Publish the stories" it puts every story the run made on a
 * timeline, the first now or at a time and each after it a gap later, an hour unless changed (ADR-141 #5). The stories
 * go to Facebook Pages and Instagram accounts alone, as stories, never as Reels (#4). The story shown beside the
 * steps wears a story's top, its place among the run's stories on it, and can be stepped through.
 */

/** The clock the window checks a timeline against moves on while it is open. */
const CLOCK_MS = 30_000;

/** The window's steps, read as any step a stepper names. */
const ORDER: readonly StepId[] = STORY_STEPS;

/** A story as the window shows and sends it: its number, its length, its small copy when its run kept one, its still. */
export type StoryClip = { readonly n: number; readonly seconds: number | null; readonly preview: string | null; readonly poster: string };

export function StoryDialog({
  runId,
  stories,
  left = [],
  total,
  accounts,
  meant,
  publications,
  onClose,
  onSent,
}: {
  runId: string;
  /** the stories this window sends, in their order: one from its card, or every one the run made that a story can be */
  stories: readonly StoryClip[];
  /** by number, the run's stories this window leaves out: their length is not one a story takes */
  left?: readonly number[];
  /** how many stories the run made: the bars over the story shown */
  total: number;
  /** the Facebook Pages and Instagram accounts, each held with why when a story cannot go there (`storyAccountsOf`) */
  accounts: readonly DraftAccount[];
  /** the accounts the run's stories were meant for */
  meant: readonly string[];
  /** these stories' publications, as the page last read them */
  publications: readonly Publication[];
  onClose: () => void;
  /** reads the run's accounts and publications again */
  onSent: () => Promise<void>;
}) {
  const t = useT();
  const { toast } = useWorkspace();
  const { publishing } = useClipsSource();
  const panelId = useSteadyId();
  const holdHintId = useSteadyId();
  const gate = useRef(pressGate());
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
  const [facebook, setFacebook] = useState(defaultStory);
  const [instagram, setInstagram] = useState(defaultStory);
  const [start, setStart] = useState<WhenDraft>({ mode: 'now' });
  const [gap, setGap] = useState<GapDraft>(DEFAULT_GAP);
  const [shown, setShown] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [sending, setSending] = useState<Sending | null>(null);

  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(clock);
  }, []);

  useReadOnReturn(onSent);
  useJoinedAccounts(
    accounts,
    useCallback(
      (joined: DraftAccount) => {
        setView(`account:${joined.id}`);
        toast('info', t('pub.connect.joined', { name: joined.name }));
      },
      [t, toast],
    ),
  );

  const numbers = stories.map((story) => story.n);
  const many = stories.length > 1;
  const first = stories[0];
  const story = stories[shown] ?? first;
  const at = ORDER.indexOf(step);
  const views = viewsOf(accounts);
  const going = accounts.filter((candidate) => chosen.includes(candidate.id) && !candidate.blocked);
  const account = accounts.find((candidate) => view === `account:${candidate.id}`);
  const accountOn = account ? chosen.includes(account.id) && !account.blocked : false;
  const done: ReadonlySet<StepId> = new Set(ORDER.slice(0, at));
  const timed = timelineOf(numbers, { start, gap }, now);

  const go = (next: StepId): void => {
    const to = ORDER.indexOf(next);
    if (to === at || to < 0) return;
    setStepDirection(to > at ? 1 : -1);
    setStep(next);
  };
  const show = (next: View): void => {
    setViewDirection(views.indexOf(next) >= views.indexOf(view) ? 1 : -1);
    setView(next);
  };
  const toggle = (accountId: string, on: boolean): void =>
    setChosen((list) => (on ? [...list.filter((id) => id !== accountId), accountId] : list.filter((id) => id !== accountId)));

  const sendStories = async (): Promise<void> => {
    if (sending) return;
    const built = buildStoryRequests({ chosen, facebook, instagram }, { start, gap }, { runId, stories: numbers, accounts, nowMs: Date.now() });
    if (!built.ok) {
      toast('bad', t(built.key, built.params));
      return;
    }
    // story by story, and inside each, account by account: a passage's parts leave in their order
    const jobs = built.requests.flatMap(({ n, request }) => inSends(request, accounts).map((send) => ({ n, send })));
    setSending({
      rows: jobs.flatMap(({ n, send }) => send.accounts.map((account) => ({ account, sent: null, ...(many ? { story: n } : {}) }))),
      at: 0,
      scheduled: built.requests.every(({ request }) => request.when.mode === 'schedule'),
    });
    // the page carries the sending: leaving it before the last account has answered would leave the rest unsent
    const askBeforeLeaving = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener('beforeunload', askBeforeLeaving);
    try {
      let answered = 0;
      for (const { send } of jobs) {
        setSending((state) => (state ? { ...state, flight: send.accounts.length } : state));
        // a request that got no answer at all is sent again, as the clip window does (BUG-59)
        const answer = await sendInBrowser(() => publishing.publish(send.request), send.accounts.length);
        // the rows of this request are the next ones in order: a story's accounts, after the stories before it
        const first = answered;
        answered += send.accounts.length;
        const at = answered;
        setSending((state) =>
          state ? { ...state, at, rows: state.rows.map((row, i) => (i >= first && i < at ? { ...row, sent: sentOf(answer, row.account.id) } : row)) } : state,
        );
        void onSent();
      }
    } finally {
      window.removeEventListener('beforeunload', askBeforeLeaving);
    }
  };
  // a second press while the first is still sending is ignored: each story goes once
  const send = (): Promise<void> => gate.current.run(sendStories);

  if (!first || !story) return null;

  // the account laid over the story: the one shown in the details, the first one it goes to at the last step
  const shownWith = step === 'details' ? (account && accountOn ? account : null) : (going[0] ?? null);
  const overlay: PreviewOverlay | null = shownWith ? { platform: shownWith.platform, name: shownWith.name, words: '', tags: [], story: { at: story.n, of: Math.max(total, story.n) } } : null;
  const back = ORDER[at - 1];
  const next = ORDER[at + 1];
  const blocker = timed.ok ? null : t(timed.key, timed.params);
  const held = going.length === 0 || blocker !== null;
  const scheduled = start.mode === 'schedule';
  const action = many
    ? t(scheduled ? 'pub.story.scheduleAll' : 'pub.story.sendAll', { n: stories.length })
    : t(scheduled ? 'pub.window.scheduleAll' : 'pub.window.sendAll', { n: going.length });

  return (
    <Modal
      open
      tall
      fit
      genie
      width={1040}
      onClose={onClose}
      title={many ? t('pub.story.windowAll') : t('pub.story.windowOne', { n: first.n })}
      bar={<Stepper current={step} done={done} onGo={go} steps={STORY_STEPS} />}
      aside={
        <PreviewColumn>
          {/* a story of its own each time another is shown: its video starts from its own beginning */}
          <ClipPreview key={story.n} src={story.preview} poster={story.poster} seconds={story.seconds} overlay={overlay} picture={null} />
          {many ? <StoryStepper at={shown} stories={stories} total={total} onShow={setShown} /> : null}
        </PreviewColumn>
      }
      overlay={
        sending ? (
          <SendOverlay
            n={first.n}
            title={many ? t('pub.story.sending') : t('pub.story.sendingOne', { n: first.n })}
            sending={sending}
            publications={publications}
            onClose={onClose}
            onBack={() => setSending(null)}
          />
        ) : undefined
      }
      footer={
        // on a phone a sentence beside the buttons takes a line of its own above them, and the buttons keep theirs
        <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {!next && blocker ? (
            // said again beside the press it holds; the field it comes from has already been heard saying it
            <span className="min-w-0 text-xs font-medium text-critical-ink max-sm:w-full">
              {blocker}
            </span>
          ) : !next && !held ? (
            // the last step's one action is held, not clicked (ADR-124): said where it is done
            <span id={holdHintId} className="min-w-0 text-xs font-medium text-ink-700 max-sm:w-full">
              {t('pub.hold.hint')}
            </span>
          ) : (
            <span className="text-xs tabular-nums text-ink-600">{t('pub.step.of', { n: at + 1, total: ORDER.length })}</span>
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
                <HoldButton label={action} icon={scheduled ? 'calendar' : 'send'} disabled={held} describedBy={held ? undefined : holdHintId} onConfirm={() => void send()} />
              </motion.div>
            )}
          </div>
        </div>
      }
    >
        <div className="relative min-w-0">
          <Swap id={step} direction={stepDirection}>
            {step === 'publish' ? (
              <StoryReviewStep
                accounts={accounts}
                draft={{ chosen, facebook, instagram }}
                stories={numbers}
                left={left}
                start={start}
                onStart={setStart}
                gap={gap}
                onGap={setGap}
                timed={timed}
                nowMs={now}
              />
            ) : (
              <div className="flex flex-col gap-5">
                <Destinations accounts={accounts} chosen={chosen} view={view} onView={show} panelId={panelId} platforms={STORY_PLATFORMS} />
                <div id={panelId} role={account ? 'tabpanel' : 'group'} aria-labelledby={account ? tabIdOf(panelId, view) : undefined} className="relative min-w-0">
                  <Swap id={view} direction={viewDirection}>
                    {account && isStoryPlatform(account.platform) ? (
                      <div className="flex flex-col gap-5">
                        <AccountHeader account={account} on={accountOn} onToggle={(on) => toggle(account.id, on)} />
                        {accountOn ? (
                          <StoryPanel
                            platform={account.platform}
                            options={account.platform === 'facebook' ? facebook : instagram}
                            onChange={account.platform === 'facebook' ? setFacebook : setInstagram}
                          />
                        ) : (
                          <OffNote hint={t('pub.story.offHint')} />
                        )}
                      </div>
                    ) : null}
                  </Swap>
                </div>
              </div>
            )}
          </Swap>
        </div>
    </Modal>
  );
}

/** Under the story shown: the one before it, where it stands among the run's stories, and the one after it. */
function StoryStepper({ at, stories, total, onShow }: { at: number; stories: readonly StoryClip[]; total: number; onShow: (index: number) => void }) {
  const t = useT();
  const story = stories[at];
  if (!story) return null;
  const step = (by: -1 | 1): void => {
    const to = at + by;
    if (to >= 0 && to < stories.length) onShow(to);
  };
  const arrow =
    'grid size-8 shrink-0 place-items-center rounded-full bg-white text-ink-800 ring-1 ring-ink-200 transition-[background-color,transform] duration-150 ease-brand hover:bg-ink-50 active:scale-[0.94] aria-disabled:cursor-not-allowed aria-disabled:text-ink-400 aria-disabled:active:scale-100';
  return (
    <div className="mt-2 flex items-center justify-between gap-2">
      {/* `aria-disabled`, not `disabled`: an arrow that disables itself under the finger drops focus to the page */}
      <button type="button" onClick={() => step(-1)} aria-disabled={at === 0 || undefined} className={arrow}>
        <Icon name="chevron-left" size={15} className="rtl:-scale-x-100" />
        <span className="sr-only">{t('pub.story.prev')}</span>
      </button>
      <span aria-live="polite" className="min-w-0 truncate text-xs font-medium tabular-nums text-ink-700">
        {t('pub.story.of', { n: story.n, total: Math.max(total, story.n) })}
      </span>
      <button type="button" onClick={() => step(1)} aria-disabled={at === stories.length - 1 || undefined} className={arrow}>
        <Icon name="chevron-right" size={15} className="rtl:-scale-x-100" />
        <span className="sr-only">{t('pub.story.next')}</span>
      </button>
    </div>
  );
}

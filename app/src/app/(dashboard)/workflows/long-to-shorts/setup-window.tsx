'use client';

import { useEffect, useRef, useState } from 'react';

import type { Failure } from '@/lib/action-result';
import { cn } from '@/lib/cn';
import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import type { RunFormat } from '@/lib/templates/content-repost/stories';
import { useWork } from '@/lib/use-work';
import { useWorkspace } from '@/lib/workspace/provider';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';

import { ClipsTarget } from '../clips-set-up';
import { useClipsSource } from '../clips-source';
import {
  blockedStep,
  canVisit,
  EMPTY_DRAFT,
  FIRST_STEP,
  openedAs,
  openingChannel,
  openingDestinations,
  readDraft,
  SETUP_STEPS,
  standingOf,
  startRequestOf,
  stepAfter,
  stepBefore,
  stepProblem,
  writeDraft,
  type SetupDraft,
  type SetupStepId,
} from './setup-model';
import type { AccountsState } from './setup-parts';
import { PublishingStep } from './setup-publishing-step';
import { ReviewStep } from './setup-review-step';
import { ModeStep, ProcessingStep, SourceStep, type SourceFields } from './setup-steps';
import { Started } from './started';

/**
 * ── The setup window (ADR-114 #5 to #11, the owner's Miro board, frames 21 and 23) ──
 *
 * "Process video" opens it over the workflow's page: a rail of the board's five
 * steps beside the open one, Back and Continue under it, and "Start
 * processing" on the last. A step may be left only when nothing holds the
 * person there (`setup-model.ts`), and the rail reaches no further than that.
 *
 * What the person chose is kept for the tab while they connect an account on
 * the Publishing page and come back; their word that the video is theirs is
 * never kept. Once a run starts the window turns into its first minutes
 * (`Started`), and what was kept is cleared.
 */

/** Where the tab keeps the draft between two openings of the window. */
const DRAFT_KEY = 'uwu.long-to-shorts.setup.v1';
/** The rail's width on a wide window: the board's own measure (frame 21). */
const RAIL = 'md:grid-cols-[188px_minmax(0,1fr)]';

const STEP_TITLE = {
  mode: 'runsetup.mode.title',
  source: 'runsetup.source.title',
  processing: 'runsetup.proc.title',
  publishing: 'runsetup.pub.title',
  review: 'runsetup.review.title',
} as const satisfies Record<SetupStepId, MessageKey>;

/** A stories run's own words for the steps that speak of what it makes (StoryX, ADR-141). */
const STORY_STEP_TITLE: Partial<Record<SetupStepId, MessageKey>> = {
  processing: 'runsetup.proc.title.storyx',
  publishing: 'runsetup.pub.title.storyx',
};

/** The tab's storage, which a browser may refuse: nothing kept is then nothing lost. */
function kept(): string | null {
  try {
    return window.sessionStorage.getItem(DRAFT_KEY);
  } catch {
    return null;
  }
}

function keep(text: string | null): void {
  try {
    if (text === null) window.sessionStorage.removeItem(DRAFT_KEY);
    else window.sessionStorage.setItem(DRAFT_KEY, text);
  } catch {
    // the choices live as long as the window does
  }
}

export function SetupWindow({
  installId,
  connectionId,
  label,
  link,
  format,
  onStarted,
  onClose,
  onAnother,
}: {
  installId: string;
  connectionId: string;
  /** the connection's name, for the control that sets clips up again */
  label: string;
  /** the link typed on the page */
  link: string;
  /** what the run makes: the tab the link was typed in, clips or StoryX (ADR-141) */
  format: RunFormat;
  /** a run has started: the page shows it in its queue once the window closes */
  onStarted: () => void;
  onClose: () => void;
  /** close, and put the page's link field back under the person's hands */
  onAnother: () => void;
}) {
  const t = useT();
  const source = useClipsSource();
  const { retry } = useWorkspace();
  const [atOpen] = useState(kept);
  const [draft, setDraft] = useState<SetupDraft>(() => openedAs(format, { ...(readDraft(atOpen, new Set()) ?? EMPTY_DRAFT), link }));
  const [step, setStep] = useState<SetupStepId>(FIRST_STEP);
  const [tried, setTried] = useState(false);
  const [accounts, setAccounts] = useState<AccountsState>({ state: 'reading' });
  const [failure, setFailure] = useState<Failure | null>(null);
  const [started, setStarted] = useState<string | null>(null);
  const [pending, start] = useWork();
  const heading = useRef<HTMLHeadingElement | null>(null);
  const linkField = useRef<HTMLInputElement | null>(null);
  const channelField = useRef<HTMLInputElement | null>(null);
  const rightsField = useRef<HTMLInputElement | null>(null);
  const fields: SourceFields = { link: linkField, channel: channelField, rights: rightsField };
  const choseDestinations = useRef(false);
  const moved = useRef(false);

  // the organization's accounts, read once: the ones ticked at first are the ones kept from before, or all of them
  useEffect(() => {
    let wanted = true;
    void source.destinations().then((res) => {
      if (!wanted) return;
      if (!res.ok) {
        setAccounts({ state: 'unread' });
        return;
      }
      setAccounts({ state: 'read', accounts: res.value.accounts });
      const channel = openingChannel(atOpen, res.value.accounts);
      setDraft((now) => ({
        ...now,
        channel: now.channel === '' ? channel : now.channel,
        destinations: choseDestinations.current ? now.destinations : openingDestinations(atOpen, res.value.accounts, format),
      }));
    });
    return () => {
      wanted = false;
    };
  }, [source, atOpen, format]);

  // kept for the tab while the window is filled in; a started run needs it no more
  useEffect(() => {
    if (started === null) keep(writeDraft(draft));
  }, [draft, started]);

  // a step the person moved to: its heading takes the focus, so the keyboard and a screen reader land on it
  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step]);

  const change = (patch: Partial<SetupDraft>) => {
    if (patch.destinations) choseDestinations.current = true;
    setFailure(null);
    setDraft((now) => ({ ...now, ...patch }));
  };

  const open = (target: SetupStepId) => {
    moved.current = true;
    setStep(target);
  };

  /** Stay on a step that holds the person: say what holds them, and hand them the field it is about. */
  const holdAt = (target: SetupStepId) => {
    setTried(true);
    if (step !== target) open(target);
    const problem = stepProblem(target, draft);
    requestAnimationFrame(() => (problem ? fields[problem] : linkField).current?.focus());
  };

  const go = (target: SetupStepId) => {
    if (canVisit(target, draft)) open(target);
    else holdAt(blockedStep(draft) ?? step);
  };

  const next = () => {
    if (stepProblem(step, draft) !== null) {
      holdAt(step);
      return;
    }
    const after = stepAfter(step);
    if (after) open(after);
  };

  const begin = () => {
    if (pending) return;
    const request = startRequestOf(draft);
    if (!request) {
      holdAt(blockedStep(draft) ?? step);
      return;
    }
    start(async () => {
      const res = await source.start(installId, request);
      if (!res.ok) {
        setFailure(res);
        return;
      }
      setFailure(null);
      keep(null);
      setStarted(res.value.runId);
      onStarted();
      retry();
    });
  };

  if (started !== null) {
    return (
      <Modal
        open
        onClose={onClose}
        title={t(format === 'stories' ? 'runsetup.title.storyx' : 'runsetup.title')}
        width={720}
        tall
        footer={
          <>
            <Button variant="ghost" icon="plus" onClick={onAnother}>
              {t('runsetup.started.another')}
            </Button>
            <ButtonLink href="/runs" icon="activity">
              {t('runsetup.started.follow')}
            </ButtonLink>
            <Button variant="solid" onClick={onClose}>
              {t('runsetup.started.done')}
            </Button>
          </>
        }
      >
        <Started runId={started} count={draft.count} />
      </Modal>
    );
  }

  const before = stepBefore(step);
  const isLast = stepAfter(step) === null;
  const at = SETUP_STEPS.indexOf(step) + 1;

  return (
    <Modal
      open
      onClose={onClose}
      title={t(format === 'stories' ? 'runsetup.title.storyx' : 'runsetup.title')}
      width={980}
      tall
      footer={
        <>
          {before ? (
            <Button variant="ghost" onClick={() => open(before)} className="me-auto">
              {t('action.back')}
            </Button>
          ) : null}
          {isLast ? (
            // `aria-disabled` while it starts: a button that disables itself under the finger drops focus to the page
            <Button variant="solid" icon="play" aria-disabled={pending || undefined} onClick={begin}>
              {pending ? t('runsetup.starting') : t('runsetup.start')}
            </Button>
          ) : (
            <Button variant="solid" iconAfter="arrow-right" onClick={next}>
              {t('runsetup.next')}
            </Button>
          )}
        </>
      }
    >
      <ClipsTarget connectionId={connectionId} label={label}>
        <div className={cn('grid gap-5', RAIL)}>
          <nav aria-label={t('runsetup.steps')}>
            <ol className="flex gap-1.5 md:flex-col">
              {SETUP_STEPS.map((id, i) => {
                const standing = standingOf(id, step, draft);
                const reachable = canVisit(id, draft);
                return (
                  <li key={id} className="md:w-full">
                    <button
                      type="button"
                      aria-current={standing === 'current' ? 'step' : undefined}
                      aria-disabled={!reachable || undefined}
                      onClick={() => go(id)}
                      className={cn(
                        'flex w-full items-center gap-2.5 rounded-in p-1.5 text-start transition-colors duration-150 ease-brand md:px-2 md:py-2',
                        standing === 'current' ? 'bg-white shadow-hair' : 'hover:bg-white/60',
                        !reachable && 'cursor-not-allowed',
                      )}
                    >
                      <span
                        className={cn(
                          'tnum grid h-7 w-7 shrink-0 place-items-center rounded-full border text-xs font-semibold',
                          standing === 'done'
                            ? 'bg-brand-mark border-transparent text-ink-900'
                            : standing === 'current'
                              ? 'border-brand-500 bg-white text-ink-900'
                              : 'border-ink-200 bg-white/70 text-ink-600',
                        )}
                      >
                        {standing === 'done' ? <Icon name="check" size={13} strokeWidth={2.5} /> : i + 1}
                      </span>
                      <span className={cn('sr-only min-w-0 truncate text-body font-medium md:not-sr-only', standing === 'todo' ? 'text-ink-600' : 'text-ink-900')}>
                        {t(`runsetup.step.${id}`)}
                      </span>
                      <span className="sr-only">, {t(`runsetup.standing.${standing}`)}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          <div className="min-w-0 md:min-h-[430px]">
            <p className="eyebrow mb-1 md:hidden">{t('runsetup.stepOf', { n: at, total: SETUP_STEPS.length })}</p>
            <h3 ref={heading} tabIndex={-1} className="text-lead font-semibold text-ink-900 outline-none">
              {t((format === 'stories' ? STORY_STEP_TITLE[step] : undefined) ?? STEP_TITLE[step])}
            </h3>
            <div className="mt-4">
              {step === 'mode' ? <ModeStep /> : null}
              {step === 'source' ? (
                <SourceStep draft={draft} onChange={change} problem={tried ? stepProblem('source', draft) : null} accounts={accounts} fields={fields} />
              ) : null}
              {step === 'processing' ? <ProcessingStep draft={draft} onChange={change} /> : null}
              {step === 'publishing' ? <PublishingStep draft={draft} onChange={change} accounts={accounts} /> : null}
              {step === 'review' ? <ReviewStep draft={draft} accounts={accounts} failure={failure} onGo={go} onSetUpAgain={() => setFailure(null)} /> : null}
            </div>
          </div>
        </div>
      </ClipsTarget>
    </Modal>
  );
}

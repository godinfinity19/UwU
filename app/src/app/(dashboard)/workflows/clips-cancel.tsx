'use client';

import { useEffect, useRef, useState } from 'react';

import type { Failure } from '@/lib/action-result';
import { can } from '@/lib/org/types';
import { useRole } from '@/lib/org/role-context';
import { useT } from '@/lib/prefs';
import type { RunRequest } from '@/lib/templates/content-repost/request';
import type { RunStatus } from '@/lib/workspace/types';
import { useUploads } from '@/components/uploads/upload-provider';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

import { afterAsking, cancelFace, isBeingStopped, sentItsFile } from './clips-cancel-model';
import { useClipsSource } from './clips-source';

/** A run's cancel as the page that follows the run holds it: what stands beside the control must say the same as it. */
export type Cancelling = {
  /** it was asked for on this page, and the server took it */
  readonly asked: boolean;
  readonly isStopping: boolean;
  readonly onAsked: (asked: boolean) => void;
};

/** `stopping` is the run's server's own word. The press is held under its run, since one window opens one run after another. */
export function useCancelling(runId: string, status: RunStatus, stopping = false): Cancelling {
  const [askedRun, setAskedRun] = useState<string | null>(null);
  const asked = askedRun === runId;
  return { asked, isStopping: isBeingStopped({ status, stopping, asked }), onAsked: (wasTaken) => setAskedRun(wasTaken ? runId : null) };
}

/**
 * ── Cancelling a run (PRD-71, ADR-248) ───────────────────────────────────────
 *
 * One control wherever a run is followed: the last screen, a video's details and Processing. A press asks first, in a
 * window that says what goes; the answer is the server's own. The control keeps its place while the run stops, so the
 * focus stays on it, and the page's own reads of the run say when it has.
 */
export function CancelRun({
  runId,
  name,
  status,
  cancelling,
  request,
  isListed = false,
  className,
}: {
  runId: string;
  /** the video's, as the person sees it */
  name: string;
  status: RunStatus;
  cancelling: Cancelling;
  request: RunRequest | null | undefined;
  /** several runs stand on the page: a screen reader hears which one this is */
  isListed?: boolean;
  className?: string;
}) {
  const t = useT();
  const mayManage = can(useRole(), 'workflows.manage');
  const [isOpen, setOpen] = useState(false);
  const face = cancelFace({ status, stopping: cancelling.isStopping, asked: cancelling.asked, mayManage });

  if (face === 'over') return <Over />;
  return (
    <>
      {face === 'none' ? null : (
        // `aria-disabled`, not `disabled`: a button that disables itself under the finger drops focus to the page
        <Button
          size="sm"
          variant="ghost"
          icon="x-circle"
          className={className}
          data-opens="cancel-run"
          aria-disabled={face === 'stopping' || undefined}
          onClick={face === 'offer' ? () => setOpen(true) : undefined}
        >
          {t(face === 'offer' ? 'clips.cancel.press' : 'clips.cancel.stopping')}
          {isListed ? <span className="sr-only"> — {name}</span> : null}
        </Button>
      )}
      {/* a run that ends while the window asks leaves nothing to cancel: the window goes with it */}
      <CancelWindow runId={runId} name={name} isOpen={isOpen && face === 'offer'} hasFile={sentItsFile(request)} onClose={() => setOpen(false)} onAsked={cancelling.onAsked} />
    </>
  );
}

/** What a cancel takes with it, before anything is asked of the server. A refusal stays here, in the server's words. */
function CancelWindow({
  runId,
  name,
  isOpen,
  hasFile,
  onClose,
  onAsked,
}: {
  runId: string;
  name: string;
  isOpen: boolean;
  hasFile: boolean;
  onClose: () => void;
  onAsked: (asked: boolean) => void;
}) {
  const t = useT();
  const { cancel } = useClipsSource();
  const { letGo } = useUploads();
  const [isAsking, setAsking] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  const close = (): void => {
    // the answer is on its way, and it is said here
    if (isAsking) return;
    setFailure(null);
    onClose();
  };

  const ask = async (): Promise<void> => {
    if (isAsking) return;
    setAsking(true);
    setFailure(null);
    const answer = await cancel(runId);
    const after = afterAsking(answer);
    setAsking(false);
    setFailure(after.failure);
    if (after.failure) return;
    // its file is no longer wanted; one still on its way stops here, and not before the server took the cancel
    letGo(runId);
    onAsked(after.asked);
    onClose();
  };

  return (
    <Modal
      open={isOpen}
      onClose={close}
      title={t('clips.cancel.title')}
      sub={name}
      width={470}
      fit
      footer={
        <>
          <Button variant="ghost" aria-disabled={isAsking || undefined} onClick={close}>
            {t('clips.cancel.keep')}
          </Button>
          <Button variant="danger" icon="x-circle" aria-disabled={isAsking || undefined} onClick={() => void ask()}>
            {t(isAsking ? 'action.working' : 'clips.cancel.press')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2.5 text-body leading-relaxed text-ink-700">
        <p>{t('clips.cancel.body')}</p>
        {hasFile ? <p>{t('clips.cancel.file')}</p> : null}
        <p>{t('clips.cancel.final')}</p>
        {failure ? (
          <p role="alert" className="rounded-in border border-critical-line bg-critical-wash/70 px-3 py-2 text-critical-ink">
            {t(failure.key, failure.params)}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

/** The control left with its run: the focus it held comes here, and a screen reader hears why. */
function Over() {
  const t = useT();
  const words = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    if (document.activeElement === document.body) words.current?.focus();
  }, []);
  return (
    <span ref={words} tabIndex={-1} className="sr-only">
      {t('clips.cancel.over')}
    </span>
  );
}

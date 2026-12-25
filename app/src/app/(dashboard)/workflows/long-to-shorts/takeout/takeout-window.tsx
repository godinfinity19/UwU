'use client';

import { useEffect, useRef } from 'react';

import { useT } from '@/lib/prefs';
import type { VideoChoices } from '@/lib/templates/content-repost/find';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

import { TakeoutList } from './takeout-list';
import { Done, Paused, Progress } from './takeout-progress';
import { useTakeout } from './use-takeout';

/**
 * ── What was found in an archive, and sending what is picked ─────────────────
 *
 * One window from the files chosen to the last video sent. The person picks, presses once, and each video becomes a
 * run of its own, one upload at a time (`use-takeout.ts`).
 */
export function TakeoutWindow({
  files,
  installId,
  choices,
  canStart,
  onClose,
}: {
  files: readonly File[];
  /** the connection's install runs are started through; null while it is not set up */
  installId: string | null;
  choices: VideoChoices;
  /** the accounts the clips are meant for have been read */
  canStart: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const { step, prepared, picked, toggle, sending, send, goOn, anyway, skip, uploadOf } = useTakeout(files, installId, choices);
  const rows = prepared?.ok ? prepared.rows : [];
  const choosing = prepared?.ok && !sending;
  const go = choices.format === 'stories' ? 'takeout.go.stories' : 'takeout.go';

  // the button pressed leaves with what it was part of, and the keyboard would fall to the page behind the window
  const body = useRef<HTMLDivElement>(null);
  const phase = !sending ? 'choosing' : sending.running ? 'running' : 'stopped';
  useEffect(() => {
    if (phase !== 'choosing' && document.activeElement === document.body) body.current?.focus();
  }, [phase]);

  return (
    <Modal
      open
      onClose={onClose}
      title={t('takeout.title')}
      sub={t('takeout.sub')}
      tall
      footer={
        choosing ? (
          <Button variant="solid" disabled={picked.size === 0 || !canStart || installId === null} onClick={() => void send()}>
            {t(go, { n: picked.size })}
          </Button>
        ) : undefined
      }
    >
      <div ref={body} tabIndex={-1} className="outline-none">
        {!prepared ? (
          <div className="flex flex-col gap-3">
            <p role="status" className="text-body text-ink-700">
              {t(`takeout.step.${step}`)}
            </p>
            <div aria-hidden className="skeleton h-[60px] rounded-in" />
            <div aria-hidden className="skeleton h-[60px] rounded-in" />
          </div>
        ) : !prepared.ok ? (
          <div role="alert" className="note-attention flex flex-col gap-1 p-3 text-body text-ink-900">
            {prepared.fileName ? (
              <bdi className="truncate font-semibold">{prepared.fileName}</bdi>
            ) : null}
            <p>{t(prepared.key, { part: prepared.part ?? 0 })}</p>
          </div>
        ) : !sending ? (
          <TakeoutList rows={rows} picked={picked} onToggle={toggle} />
        ) : sending.elsewhere ? (
          <div className="flex flex-col items-start gap-3">
            <p role="alert" className="note-attention p-3 text-body text-ink-900">
              {t('takeout.elsewhere')}
            </p>
            <Button variant="outline" size="sm" onClick={goOn}>
              {t('action.retry')}
            </Button>
          </div>
        ) : sending.running ? (
          <Progress sending={sending} rows={rows} uploadOf={uploadOf} />
        ) : sending.pause ? (
          <Paused sending={sending} rows={rows} onGoOn={goOn} onAnyway={anyway} onSkip={skip} />
        ) : (
          <Done sending={sending} rows={rows} />
        )}
      </div>
    </Modal>
  );
}

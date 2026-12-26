'use client';

import { fileSize } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { useLocale, useT } from '@/lib/prefs';
import { Button, ButtonLink } from '@/components/ui/Button';

import { sentShare, type Upload } from '@/lib/uploads/upload-model';
import type { Row } from './prepare';
import { isLeft, type Sending } from './use-takeout';

/** What a video is in while it is this one's turn. */
const AT_WORK: ReadonlySet<string> = new Set(['checking', 'starting', 'sending']);

/** The video being sent, or about to be, by its place among all that were picked. */
export function Progress({ sending, rows, uploadOf }: { sending: Sending; rows: readonly Row[]; uploadOf: (runId: string) => Upload | undefined }) {
  const t = useT();
  const locale = useLocale();
  const current = sending.queue.find((one) => AT_WORK.has(sending.steps[one.key] ?? '')) ?? null;
  const done = sending.queue.filter((one) => !isLeft(sending, one.key)).length;
  const runId = current ? (sending.runIds[current.key] ?? current.runId) : null;
  const isChecking = current !== null && sending.steps[current.key] === 'checking';
  const upload = runId && !isChecking ? uploadOf(runId) : undefined;
  const share = upload ? sentShare(upload) : 0;
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="text-body font-semibold text-ink-900">
        {t('takeout.sending', { done: Math.min(done + 1, sending.queue.length), total: sending.queue.length })}
      </p>
      {current ? <Title row={rows.find((row) => row.key === current.key)} /> : null}
      <div
        role="progressbar"
        aria-label={t('upload.title.sending')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={share}
        className="h-1.5 overflow-hidden rounded-full bg-ink-900/10"
      >
        <span className="bg-brand-mark block h-full rounded-full transition-[width] motion-reduce:transition-none" style={{ width: `${share}%` }} />
      </div>
      {isChecking ? (
        <p className="text-xs text-ink-700">{t('takeout.checking')}</p>
      ) : upload ? (
        <p className="tnum text-xs text-ink-700">{t('source.sending', { sent: fileSize(upload.received, locale), total: fileSize(upload.sizeBytes, locale) })}</p>
      ) : null}
      <p className="sheet-note rounded-in p-3 text-body text-ink-700">{t('takeout.keepOpen')}</p>
    </div>
  );
}

type PausedProps = { sending: Sending; rows: readonly Row[]; onGoOn: () => void; onAnyway: (key: string) => void; onSkip: (key: string) => void };

/** Why sending stopped, and the two ways on: again (anyway, for a video that waits for Google), or past this video. */
export function Paused({ sending, rows, onGoOn, onAnyway, onSkip }: PausedProps) {
  const t = useT();
  const { pause } = sending;
  if (!pause) return null;
  const why = 'failure' in pause ? t(pause.failure.key, pause.failure.params) : t(`source.why.${pause.stop}`);
  const waits = 'failure' in pause && pause.failure.key === 'takeout.err.waits';
  return (
    <div className="flex flex-col gap-3">
      <Title row={rows.find((row) => row.key === pause.key)} />
      <p role="alert" className="note-attention p-3 text-body text-ink-900">
        {why}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="solid" size="sm" onClick={waits ? () => onAnyway(pause.key) : onGoOn}>
          {t(waits ? 'lts.already.start' : 'action.retry')}
        </Button>
        <Button variant="outline" size="sm" onClick={() => onSkip(pause.key)}>
          {t('takeout.skip')}
        </Button>
      </div>
    </div>
  );
}

/** Why a picked video was left, said beside its title once the pull is over. */
const WHY_LEFT: Readonly<Record<string, MessageKey>> = {
  damaged: 'source.why.damaged',
  'other-file': 'source.why.other-file',
  already: 'takeout.err.already',
};

/** How it ended: how many went, and the ones that were left. */
export function Done({ sending, rows }: { sending: Sending; rows: readonly Row[] }) {
  const t = useT();
  const sent = sending.queue.filter((one) => sending.steps[one.key] === 'sent').length;
  const left = sending.queue.flatMap((one) => {
    const why = WHY_LEFT[sending.steps[one.key] ?? ''];
    return why ? [{ key: one.key, why }] : [];
  });
  return (
    <div className="flex flex-col gap-4">
      <p role="status" className="text-body font-semibold text-ink-900">
        {sent === 0 ? t('takeout.done.none') : t('takeout.done', { n: sent })}
      </p>
      {left.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {left.map((one) => (
            <li key={one.key} className="note-attention p-3">
              <Title row={rows.find((row) => row.key === one.key)} />
              <p className="text-body text-ink-900">{t(one.why)}</p>
            </li>
          ))}
        </ul>
      ) : null}
      {sent > 0 ? (
        <ButtonLink href="/runs" variant="tonal" size="sm" className="self-start">
          {t('takeout.processing')}
        </ButtonLink>
      ) : null}
    </div>
  );
}

function Title({ row }: { row: Row | undefined }) {
  if (!row) return null;
  return (
    <p dir="auto" className="align-page truncate text-body text-ink-900">
      {row.video?.title || row.name}
    </p>
  );
}

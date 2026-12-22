'use client';

import type { ReactNode } from 'react';

import type { Failure } from '@/lib/action-result';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import { shownAccountName } from '@/lib/publishing/platforms';
import { DOOR_REGISTRY } from '@/lib/templates/content-repost/doors';
import { youtubeVideoId } from '@/lib/templates/content-repost/link';
import { YOUTUBE_TAKES } from '@/lib/templates/content-repost/sources';
import { Icon } from '@/components/ui/Icon';
import { Tag } from '@/components/ui/Pill';
import { DoorSoonBadge } from '@/components/ui/SoonBadge';

import { curedBySetUp } from '../clips-model';
import { Refusal, SetUpControl } from '../clips-set-up';
import type { SetupDraft, SetupStepId } from './setup-model';
import { ROW, type AccountsState } from './setup-parts';

/* ── The setup window's fifth step: the review (ADR-114 #5) ────────────────── */

/**
 * What is about to start, each line with the way back to the step that set it; under it, what the server said
 * if a start was refused, and the control that sets clips up again when that is what it asked for.
 */
export function ReviewStep({
  draft,
  accounts,
  failure,
  onGo,
  onSetUpAgain,
}: {
  draft: SetupDraft;
  accounts: AccountsState;
  failure: Failure | null;
  onGo: (step: SetupStepId) => void;
  onSetUpAgain: () => void;
}) {
  const t = useT();
  const videoId = youtubeVideoId(draft.link);
  const known = accounts.state === 'read' ? accounts.accounts : [];
  const meant = known.filter((account) => draft.destinations.includes(account.id));
  const channel = known.find((account) => account.id === draft.channel);

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col">
        <ReviewLine label={t('runsetup.review.video')} onChange={() => onGo('source')}>
          <span dir="ltr" className="ltr-num break-all font-mono text-mono-lg text-ink-900">
            {videoId ? `youtu.be/${videoId}` : draft.link}
          </span>
        </ReviewLine>
        {YOUTUBE_TAKES === 'owner-file' ? (
          <>
            <ReviewLine label={t('runsetup.review.channel')} onChange={() => onGo('source')}>
              {channel ? <bdi className="break-words">{shownAccountName(channel)}</bdi> : null}
            </ReviewLine>
            <ReviewLine label={t('runsetup.review.file')} onChange={() => onGo('source')}>
              <span className="inline-flex flex-wrap items-center gap-1.5">
                {t(DOOR_REGISTRY.upload.nameKey)}
                <DoorSoonBadge id="upload" />
              </span>
            </ReviewLine>
          </>
        ) : (
          <ReviewLine label={t('runsetup.review.rights')} onChange={() => onGo('source')}>
            <span className="inline-flex items-center gap-1.5">
              <Icon name="check" size={13} strokeWidth={2.25} className="text-success-ink" />
              {t('runsetup.review.rights.yes')}
            </span>
          </ReviewLine>
        )}
        <ReviewLine label={t('clips.quality.label')} onChange={() => onGo('processing')}>
          {t(`clips.quality.${draft.quality}`)}
        </ReviewLine>
        <ReviewLine label={t('runsetup.review.count')} onChange={() => onGo('processing')}>
          {t('runsetup.proc.count.option', { n: draft.count })}
        </ReviewLine>
        <ReviewLine label={t('runsetup.review.dest')} onChange={() => onGo('publishing')}>
          {meant.length === 0 ? (
            <span className="text-ink-700">{t('runsetup.review.dest.none')}</span>
          ) : (
            <span className="flex flex-wrap gap-1.5">
              {meant.map((account) => (
                <Tag key={account.id} caps={false}>
                  <bdi>{shownAccountName(account)}</bdi>
                </Tag>
              ))}
            </span>
          )}
        </ReviewLine>
      </ul>
      <p className="flex items-start gap-1.5 text-xs text-ink-600">
        <Icon name="info" size={12} className="mt-[2px] shrink-0" />
        {t('runsetup.review.note')}
      </p>
      {failure ? <Refusal failure={failure} /> : null}
      {curedBySetUp(failure) ? <SetUpControl again onSetUp={onSetUpAgain} /> : null}
    </div>
  );
}

function ReviewLine({ label, children, onChange }: { label: string; children: ReactNode; onChange: () => void }) {
  const t = useT();
  return (
    <li className={cn(ROW, 'flex flex-wrap items-center gap-x-4 gap-y-1')}>
      <span className="w-36 shrink-0 text-xs font-medium text-ink-600">{label}</span>
      <span className="min-w-[min(100%,10rem)] flex-1 text-body text-ink-900">{children}</span>
      <button type="button" onClick={onChange} className="rounded-sm text-xs font-medium text-brand-700 hover:underline">
        {t('runsetup.review.change')}
        <span className="sr-only">: {label}</span>
      </button>
    </li>
  );
}

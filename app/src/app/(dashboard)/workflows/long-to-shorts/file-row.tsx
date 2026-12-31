'use client';

import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import type { DoorId } from '@/lib/templates/content-repost/doors';
import { DoorSoonBadge } from '@/components/ui/SoonBadge';

import { InnerButton, PHONE_WORDS, Rolling, Said, WAY_WORDS } from './source-field-faces';

/**
 * ── The field while it waits for a video: its words, and the button that chooses a file ───
 *
 * The words say what the field takes, or name the way whose face passes. A narrow field has room for what it takes and
 * nothing that passes.
 */
export function FileRow({
  passing,
  noChannel,
  onFile,
  onWays,
}: {
  /** the way whose words pass; null where the field rests */
  passing: DoorId | null;
  noChannel: boolean;
  onFile: () => void;
  /** opens the list of ways */
  onWays: () => void;
}) {
  const t = useT();
  const way = passing ?? 'upload';
  return (
    <div className="flex h-full items-center gap-2 pe-1.5">
      <Words shut={noChannel} onPress={onFile} className="[@container(min-width:460px)]:hidden">
        <span className="line-clamp-2 text-body leading-tight">
          <Said wide={t(WAY_WORDS.upload.face)} phone={t(PHONE_WORDS.face)} />
        </span>
      </Words>
      <Words shut={noChannel} onPress={way === 'upload' ? onFile : onWays} className="hidden [@container(min-width:460px)]:grid">
        <Rolling id={way} className="flex items-center gap-2.5">
          <span className="truncate text-sub leading-tight">{t(WAY_WORDS[way].face)}</span>
          <DoorSoonBadge id={way} />
        </Rolling>
      </Words>
      <InnerButton icon="upload" marks="file" live={!noChannel} onPress={onFile}>
        {t('lts.field.file')}
      </InnerButton>
    </div>
  );
}

/** Words a pointer may press as a shortcut; a keyboard and a screen reader have the file button and the chooser. */
function Words({ shut, onPress, className, children }: { shut: boolean; onPress: () => void; className: string; children: ReactNode }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden
      disabled={shut}
      onClick={onPress}
      className={cn('grid h-full min-w-0 flex-1 items-center overflow-hidden text-start text-ink-600 outline-none disabled:cursor-not-allowed', className)}
    >
      {children}
    </button>
  );
}

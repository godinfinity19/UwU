'use client';

import { useT } from '@/lib/prefs';
import { isolate } from '@/lib/text';
import { ConfirmDialog } from '@/components/ui/Confirm';

/**
 * What a press on "Process video" opens when a run of that video still waits or works (the owner's order, 2026-12-24):
 * nothing has started yet, and only the person's own press here starts another run, which then waits its turn. Open
 * while `video` names one. The page draws it, not the field, so it stays whatever the field does meanwhile.
 */
export function AlreadyRunning({ video, onStart, onClose }: { video: string | null; onStart: () => Promise<void>; onClose: () => void }) {
  const t = useT();
  return (
    <ConfirmDialog
      open={video !== null}
      onClose={onClose}
      onConfirm={onStart}
      title={t('lts.already.title')}
      body={t('lts.already.body', { video: isolate(video ?? '') })}
      confirmLabel={t('lts.already.start')}
      tone="neutral"
    />
  );
}

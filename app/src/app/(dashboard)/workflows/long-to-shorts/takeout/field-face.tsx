'use client';

import type { Ref } from 'react';

import { useT } from '@/lib/prefs';
import { ButtonLink } from '@/components/ui/Button';

/**
 * ── What the field's Takeout face holds beside its line ──────────────────────
 *
 * The link to Google Takeout with only YouTube chosen, and the chooser that takes the zip files it gives, every part
 * at once. The files stay in the browser (`takeout-window.tsx`).
 */

const TAKEOUT_URL = 'https://takeout.google.com/settings/takeout/custom/youtube';

/** Whether these are archives by their names, so that dropping them anywhere on the field means the Takeout way. */
export const areArchives = (files: readonly File[]): boolean => files.length > 0 && files.every((file) => file.name.toLowerCase().endsWith('.zip'));

export function OpenTakeout() {
  const t = useT();
  return (
    <ButtonLink href={TAKEOUT_URL} variant="paper" size="sm" iconAfter="external" newTab>
      {t('lts.field.takeoutOpen')}
      <span className="sr-only">{t('clips.clip.newTab')}</span>
    </ButtonLink>
  );
}

export function ArchiveInput({ ref, onFiles }: { ref: Ref<HTMLInputElement>; onFiles: (files: File[]) => void }) {
  return (
    <input
      ref={ref}
      type="file"
      accept=".zip,application/zip"
      multiple
      tabIndex={-1}
      aria-hidden
      className="sr-only"
      onChange={(event) => {
        const files = Array.from(event.target.files ?? []);
        // emptied, so choosing the same archive again is a change
        event.target.value = '';
        if (files.length > 0) onFiles(files);
      }}
    />
  );
}

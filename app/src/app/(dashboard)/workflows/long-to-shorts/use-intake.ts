import { useState, type ClipboardEvent, type DragEvent, type RefObject } from 'react';

import { dropOf, linkAlone, mayTake } from './field-intake';

/**
 * ── A paste or a drop anywhere on the field ─────────────────────────────────
 *
 * Taken on the whole of it, its sentence and its button included: what is let go beside the capsule would open in place
 * of the page. What each one is, `field-intake.ts` reads.
 */
export function useIntake({
  noChannel,
  takesFiles,
  text,
  onLink,
  onFiles,
}: {
  /** no channel is connected: a paste or a drop is stopped, and nothing is read of it */
  noChannel: boolean;
  takesFiles: boolean;
  /** the field's text, while it holds one */
  text: RefObject<HTMLInputElement | null>;
  onLink: (link: string) => void;
  onFiles: (files: File[]) => void;
}) {
  const [dragging, setDragging] = useState(false);
  return {
    /** something the field would take is over it */
    dragging,
    handlers: {
      onPaste: (event: ClipboardEvent<HTMLDivElement>): void => {
        // a window opened from the field is its child to React, never on the page
        if (!event.currentTarget.contains(event.target as Node)) return;
        const pasted = event.clipboardData.getData('text');
        const link = linkAlone(pasted);
        // other text goes into the field's own text, to be judged with what is there; beside a video it is nothing
        if (link === null && (!text.current || event.target === text.current)) return;
        event.preventDefault();
        if (!noChannel) onLink(link ?? pasted);
      },
      onDragOver: (event: DragEvent<HTMLDivElement>): void => {
        const { types } = event.dataTransfer;
        if (!mayTake(types)) return;
        // taken or not, the browser must not open it in place of the page
        event.preventDefault();
        const taken = !noChannel && (takesFiles || !types.includes('Files'));
        if (!taken) event.dataTransfer.dropEffect = 'none';
        setDragging(taken);
      },
      onDragLeave: (event: DragEvent<HTMLDivElement>): void => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      },
      onDrop: (event: DragEvent<HTMLDivElement>): void => {
        event.preventDefault();
        setDragging(false);
        const dropped = dropOf(event.dataTransfer);
        if (!dropped || noChannel) return;
        if (dropped.kind === 'link') onLink(dropped.link);
        else onFiles(dropped.files);
      },
    },
  };
}

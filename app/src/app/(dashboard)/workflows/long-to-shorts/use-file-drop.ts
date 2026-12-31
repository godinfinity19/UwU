import { useState, type DragEvent } from 'react';

/**
 * ── A file dropped anywhere on the field ────────────────────────────────────
 *
 * Taken on the whole of it, its sentence and its button included: what is let go beside the capsule would open in place
 * of the page. A link or a text is stopped the same way, and nothing is read of it.
 */
export function useFileDrop({ takesFiles, onFiles }: { takesFiles: boolean; onFiles: (files: File[]) => void }) {
  const [dragging, setDragging] = useState(false);
  return {
    /** something the field would take is over it */
    dragging,
    handlers: {
      onDragOver: (event: DragEvent<HTMLDivElement>): void => {
        // taken or not, the browser must not open it in place of the page
        event.preventDefault();
        const taken = takesFiles && event.dataTransfer.types.includes('Files');
        if (!taken) event.dataTransfer.dropEffect = 'none';
        setDragging(taken);
      },
      onDragLeave: (event: DragEvent<HTMLDivElement>): void => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      },
      onDrop: (event: DragEvent<HTMLDivElement>): void => {
        event.preventDefault();
        setDragging(false);
        const files = Array.from(event.dataTransfer.files);
        if (takesFiles && files.length > 0) onFiles(files);
      },
    },
  };
}

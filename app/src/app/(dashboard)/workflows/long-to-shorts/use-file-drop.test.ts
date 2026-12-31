import type { DragEvent } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mount, render } from '@/test/hook-host';

import { useFileDrop } from './use-file-drop';

/**
 * What is let go over the field. What is promised: a file is taken where the field takes one, a link or a text never is,
 * and nothing dropped on the field is left to the browser, which would open it in place of the page.
 */

vi.mock('react', async (original) => ({ ...(await original<object>()), ...(await import('@/test/hook-host')).hooks }));

const FILE = new File(['bytes'], 'holiday.mp4', { type: 'video/mp4' });
const LINK_KINDS = ['text/uri-list', 'text/html', 'text/plain'];

const onFiles = vi.fn();

/** The hook as the field calls it, drawn again. */
function drop(takesFiles = true): ReturnType<typeof useFileDrop> {
  let drawn: ReturnType<typeof useFileDrop> | undefined;
  const hook = useFileDrop;
  render(() => {
    drawn = hook({ takesFiles, onFiles });
    return null;
  });
  if (!drawn) throw new Error('the hook was not drawn');
  return drawn;
}

/** A drag over the field, carrying what `types` name and `files`. */
function drag(types: readonly string[], files: readonly File[] = []) {
  const event = { preventDefault: vi.fn(), dataTransfer: { types, files, dropEffect: 'copy' } };
  return { event: event as unknown as DragEvent<HTMLDivElement>, seen: event };
}

beforeEach(() => {
  mount();
  onFiles.mockReset();
});

describe('what is dropped on the field', () => {
  it('is taken when it is a file, and the field shows that it would be', () => {
    const over = drag(['Files']);
    drop().handlers.onDragOver(over.event);
    expect(drop().dragging).toBe(true);
    expect(over.seen.dataTransfer.dropEffect).toBe('copy');

    const let_go = drag(['Files'], [FILE]);
    drop().handlers.onDrop(let_go.event);
    expect(onFiles).toHaveBeenCalledExactlyOnceWith([FILE]);
    expect(drop().dragging).toBe(false);
  });

  it('is never a link or a text: it is stopped, and nothing is read of it', () => {
    const over = drag(LINK_KINDS);
    drop().handlers.onDragOver(over.event);
    expect(over.seen.preventDefault).toHaveBeenCalledOnce();
    expect(over.seen.dataTransfer.dropEffect).toBe('none');
    expect(drop().dragging).toBe(false);

    const let_go = drag(LINK_KINDS);
    drop().handlers.onDrop(let_go.event);
    expect(let_go.seen.preventDefault).toHaveBeenCalledOnce();
    expect(onFiles).not.toHaveBeenCalled();
  });

  it('is stopped, and not taken, where the field takes no file', () => {
    const over = drag(['Files']);
    drop(false).handlers.onDragOver(over.event);
    expect(over.seen.preventDefault).toHaveBeenCalledOnce();
    expect(over.seen.dataTransfer.dropEffect).toBe('none');

    drop(false).handlers.onDrop(drag(['Files'], [FILE]).event);
    expect(onFiles).not.toHaveBeenCalled();
  });
});

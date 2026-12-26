import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { findAll, leave, mount, render } from '@/test/hook-host';

import { PictureSlot } from './cover';

/** A slot keeps the person's last word, however long an earlier picture takes to read (`PictureSlot`). */

const reading = vi.hoisted(() => ({ done: [] as ((made: Blob | null) => void)[] }));
vi.mock('react', async (original) => ({ ...(await original<object>()), ...(await import('@/test/hook-host')).hooks }));
vi.mock('./image', async (original) => ({ ...(await original<object>()), coverFromFile: () => new Promise((done) => reading.done.push(done)), useObjectUrl: () => null }));
vi.mock('@/lib/prefs', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/steady-id', () => ({ useSteadyId: () => 'id' }));

const file = (name: string) => new File([name], `${name}.jpg`, { type: 'image/jpeg' });
const settle = () => new Promise<void>((done) => setTimeout(done, 0));
const is = (type: string) => (element: ReactElement) => element.type === type;

beforeEach(() => {
  reading.done.length = 0;
  mount();
});

const slot = (onChange: (image: Blob | null) => void, image: Blob | null = null) => {
  const draw = (): ReactNode => render(() => PictureSlot({ image, onChange }));
  const input = findAll<{ onChange: (event: unknown) => void }>(draw(), is('input'))[0]!;
  return { draw, pick: (name: string) => input.props.onChange({ target: { files: [file(name)], value: name } }) };
};

describe('a picture slot', () => {
  it('keeps the picture picked last, when the one before it finishes reading after it', async () => {
    const onChange = vi.fn();
    const { pick } = slot(onChange);
    pick('first');
    pick('second');
    const [first, second] = reading.done;
    const last = new Blob(['second']);

    second!(last);
    first!(new Blob(['first']));
    await settle();

    expect(onChange.mock.calls).toEqual([[last]]);
  });

  // its report sets the cover's choice to "upload", which the person has meanwhile left for another
  it('says nothing of a picture that finishes reading after the slot has left', async () => {
    const onChange = vi.fn();
    const { pick } = slot(onChange);
    pick('late');
    leave();

    reading.done[0]!(new Blob(['late']));
    await settle();

    expect(onChange).not.toHaveBeenCalled();
  });

  it('stays empty when the picture is removed while another is being read', async () => {
    const onChange = vi.fn();
    const { draw, pick } = slot(onChange, new Blob(['held']));
    pick('new');
    findAll<{ onClick: () => void }>(draw(), (element) => (element.props as { icon?: string }).icon === 'trash')[0]!.props.onClick();

    reading.done[0]!(new Blob(['new']));
    await settle();

    expect(onChange.mock.calls).toEqual([[null]]);
  });
});

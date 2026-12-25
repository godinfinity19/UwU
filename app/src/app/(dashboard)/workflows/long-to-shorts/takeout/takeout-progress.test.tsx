import type { ReactElement, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Button } from '@/components/ui/Button';
import { fail } from '@/lib/action-result';
import { findAll } from '@/test/hook-host';

import { Paused } from './takeout-progress';
import type { Sending } from './use-takeout';

vi.mock('@/lib/prefs', () => ({ useT: () => (key: string) => key, useLocale: () => 'en' }));

const pausedOn = (key: Parameters<typeof fail>[0]): Sending => ({ queue: [], steps: {}, runIds: {}, running: false, elsewhere: false, pause: { key: 'a', failure: fail(key) } });
const buttons = (key: Parameters<typeof fail>[0], onAnyway: (key: string) => void = vi.fn()) => {
  const drawn: ReactNode = Paused({ sending: pausedOn(key), rows: [], onGoOn: vi.fn(), onSkip: vi.fn(), onAnyway });
  return findAll<{ children: unknown; onClick: () => void }>(drawn, (element: ReactElement) => element.type === Button);
};

describe('why sending stopped', () => {
  it('lets the person start a video that waits for Google anyway, or skip it', () => {
    const onAnyway = vi.fn();
    const shown = buttons('takeout.err.waits', onAnyway);

    expect(shown.map((button) => button.props.children)).toEqual(['lts.already.start', 'takeout.skip']);
    shown[0]!.props.onClick();
    expect(onAnyway).toHaveBeenCalledWith('a');
  });

  it('offers another try for anything else', () => {
    expect(buttons('clips.err.engine').map((button) => button.props.children)).toEqual(['action.retry', 'takeout.skip']);
  });
});

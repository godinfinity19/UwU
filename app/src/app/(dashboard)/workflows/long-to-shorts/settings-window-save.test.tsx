import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultClipsSettings, defaultStoriesSettings } from '@/lib/automation/settings';
import { MESSAGES } from '@/lib/messages';
import { PrefsProvider } from '@/lib/prefs';
import type * as ButtonModule from '@/components/ui/Button';
import type * as ModalModule from '@/components/ui/Modal';

import type * as SourceModule from '../clips-source';
import { ClipsSettingsWindow } from './full-clips';
import { SettingsWindow } from './full-storyx';

/*
 * A settings window turns an automation on, or keeps it on. Only the switch turns one off, so Save in the window of an
 * automation that is already on (`turningOn` false) must not send `enabled: false`.
 */

/** each button's handler by its words, as the window renders it */
const presses = vi.hoisted(() => new Map<string, () => void>());

vi.mock('../clips-source', async (original) => ({ ...(await original<typeof SourceModule>()), useClipsSource: () => ({}) }));

// the window's footer alone: its body is not what is under test
vi.mock('@/components/ui/Modal', async (original) => ({
  ...(await original<typeof ModalModule>()),
  Modal: ({ footer }: { footer?: ReactNode }) => <>{footer}</>,
}));

vi.mock('@/components/ui/Button', async (original) => ({
  ...(await original<typeof ButtonModule>()),
  Button: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => {
    if (typeof children === 'string' && onClick) presses.set(children, onClick);
    return <button type="button">{children}</button>;
  },
}));

const view = { sources: [], accounts: [], automation: null, recent: [] };
const shared = { open: true, turningOn: false, view, busy: false, onClose: () => {} };

function pressSave(window: ReactNode): void {
  renderToStaticMarkup(<PrefsProvider>{window}</PrefsProvider>);
  const save = presses.get(MESSAGES.en['auto.fsx.save']);
  expect(save).toBeDefined();
  save?.();
}

beforeEach(() => {
  presses.clear();
});

describe('Save in the window of an automation that is on', () => {
  it('keeps full automation of clips on', () => {
    const onSave = vi.fn(async () => {});
    pressSave(<ClipsSettingsWindow {...shared} initial={{ accountId: 'channel', settings: defaultClipsSettings(), rights: false }} onSave={onSave} />);

    expect(onSave).toHaveBeenCalledWith(expect.anything(), true);
  });

  it('keeps Full StoryX on', () => {
    const onSave = vi.fn(async () => {});
    pressSave(<SettingsWindow {...shared} initial={{ accountId: 'channel', settings: defaultStoriesSettings(), rights: false }} onSave={onSave} />);

    expect(onSave).toHaveBeenCalledWith(expect.anything(), true);
  });
});

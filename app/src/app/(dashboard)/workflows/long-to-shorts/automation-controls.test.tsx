import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';

import { Switch } from '@/components/ui/Switch';
import { ok } from '@/lib/action-result';
import { defaultStoriesSettings } from '@/lib/automation/defaults';
import { findAll, mount, render } from '@/test/hook-host';

import { AutomationHead } from './automation-head';
import { ClipsSettingsWindow, FullClipsControls } from './full-clips';
import { FullStoryXControls, SettingsWindow } from './full-storyx';

/** What both automations' switch does, held for the two alike. */

const source = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn(), told: vi.fn() }));

vi.mock('react', async (original) => ({ ...(await original<typeof ReactModule>()), ...(await import('@/test/hook-host')).hooks }));
vi.mock('@/lib/prefs', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/steady-id', () => ({ useSteadyId: () => 'id' }));
vi.mock('@/lib/workspace/provider', () => ({ useWorkspace: () => ({ installsUnread: false }) }));
vi.mock('../clips-source', () => ({ useClipsSource: () => ({ automation: source, clipsAutomation: source }) }));

const settle = () => new Promise<void>((done) => setTimeout(done, 0));
const is = (type: unknown) => (element: ReactElement) => element.type === type;
const SOURCES = [{ id: 'yt', name: 'Channel', handle: null, picture: null, link: null }];
const view = (automation: object | null) => ({ sources: SOURCES, accounts: [], automation, recent: [] });
const automation = (over: object = {}) => ({ enabled: false, sourceAccountId: 'yt', settings: { destinations: ['fb'] }, rightsAt: '2026-01-01T00:00:00Z', ...over });

beforeEach(() => {
  source.read.mockReset();
  source.save.mockReset().mockImplementation(async (input: { enabled: boolean }) => ok(view(automation({ enabled: input.enabled }))));
  mount();
});

describe.each([
  ['clips', FullClipsControls, ClipsSettingsWindow],
  ['stories', FullStoryXControls, SettingsWindow],
] as const)('the switch of the %s automation', (_name, Controls, Window) => {
  const heard = vi.fn();
  const draw = (): ReactNode => render(() => Controls({ installId: 'i', onHeard: heard }));
  const head = () => findAll<{ onToggle: (next: boolean) => void; standing: string }>(draw(), is(AutomationHead))[0]!;
  const window = () => findAll<{ open: boolean; turningOn: boolean; initial: { accountId: string; rights: boolean } }>(draw(), is(Window))[0]!;

  const shown = async (held: object | null) => {
    source.read.mockResolvedValue(ok(view(held)));
    draw();
    await settle();
    draw();
  };

  it('turns on at once when it has a statement, a channel and somewhere to go', async () => {
    await shown(automation());
    head().props.onToggle(true);
    await settle();

    expect(source.save).toHaveBeenCalledWith({ installId: 'i', accountId: 'yt', settings: { destinations: ['fb'] }, enabled: true, rights: false });
    expect(window().props.open).toBe(false);
    expect(heard).toHaveBeenLastCalledWith({ kind: 'read', view: expect.objectContaining({ automation: expect.objectContaining({ enabled: true }) }) });
  });

  it.each([
    ['no statement', { rightsAt: null }],
    ['no channel', { sourceAccountId: null }],
    ['nowhere to go', { settings: { destinations: [] } }],
  ])('opens the window to turn it on with %s', async (_why, over) => {
    await shown(automation(over));
    head().props.onToggle(true);

    expect(source.save).not.toHaveBeenCalled();
    expect(window().props).toMatchObject({ open: true, turningOn: true });
  });

  it('turns off at once, and starts a new one from the first channel', async () => {
    await shown(automation({ enabled: true }));
    head().props.onToggle(false);
    await settle();
    expect(source.save).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));

    mount();
    await shown(null);
    expect(window().props.initial).toMatchObject({ accountId: 'yt', rights: false });
  });
});

describe.each([
  ['clips', ClipsSettingsWindow],
  ['stories', SettingsWindow],
] as const)('the settings window of the %s automation', (_name, Window) => {
  const settings = { destinations: [], publish: { mode: 'drafts' }, quality: 'max', hooks: false, count: 1, style: 'highlights', stories: {}, pinterestBoards: {} };
  const save = vi.fn(async () => {});
  const open = (turningOn: boolean): ReactNode =>
    render(() =>
      (Window as typeof SettingsWindow)({
        open: true,
        turningOn,
        view: view(null) as never,
        initial: { accountId: 'yt', settings: settings as never, rights: false },
        busy: false,
        onClose: () => {},
        onSave: save,
      }),
    );
  /** the window's whole tree, the parts in its footer and the ones drawn from a part's props included */
  const words = (tree: ReactNode): string => JSON.stringify(tree, (key, value) => (key === '_owner' || key === '_store' ? undefined : value));

  it('asks for the statement only when it turns the automation on', () => {
    expect(words(open(true))).toContain('auto.rights');
    mount();
    expect(words(open(false))).not.toContain('auto.rights');
  });
});

describe('the accounts stories go to', () => {
  it('names each switch apart when a Page and its Instagram account share a name', () => {
    const accounts = [
      { id: 'fb', platform: 'facebook', name: 'Nour' },
      { id: 'ig', platform: 'instagram', name: 'Nour' },
    ];
    const drawn = render(() =>
      SettingsWindow({
        open: true,
        turningOn: false,
        view: { ...view(null), accounts } as never,
        initial: { accountId: 'yt', settings: defaultStoriesSettings(), rights: false },
        busy: false,
        onClose: vi.fn(),
        onSave: vi.fn(),
      }),
    );

    const names = findAll<{ 'aria-label': string }>(drawn, is(Switch)).map((element) => element.props['aria-label']);
    expect(names).toContain('Nour Facebook');
    expect(names).toContain('Nour Instagram');
  });
});

import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';

import { ok } from '@/lib/action-result';
import { findAll, mount, render } from '@/test/hook-host';

import { useClipsSource } from './clips-source';
import { AutomationHead, ReadFailed } from './long-to-shorts/automation-head';
import { FullClipsControls } from './long-to-shorts/full-clips';
import { FullStoryXControls } from './long-to-shorts/full-storyx';
import { WriterBar } from './publish/writer';
import { WriterCard } from './writer-card';

/**
 * A server action whose request never came back (the network, a deploy in between) still has an answer on the page:
 * nothing waits for good, and the words say what to do.
 */

const actions = vi.hoisted(() => ({
  readFullClips: vi.fn(),
  saveFullClips: vi.fn(),
  readFullStoryX: vi.fn(),
  saveFullStoryX: vi.fn(),
  cancelPublication: vi.fn(),
  setAsideDraft: vi.fn(),
  burnHooks: vi.fn(),
  readEditor: vi.fn(),
  told: vi.fn(),
}));

vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  ...(await import('@/test/hook-host')).hooks,
  useContext: (context: { _currentValue: unknown }) => context._currentValue,
}));
vi.mock('@/lib/prefs', () => ({ useT: () => (key: string) => key, useLocale: () => 'en' }));
vi.mock('@/lib/workspace/provider', () => ({ useWorkspace: () => ({ toast: vi.fn() }) }));
vi.mock('@/lib/steady-id', () => ({ useSteadyId: () => 'id' }));
vi.mock('@/lib/observability/client', () => ({ reportTrouble: actions.told }));
vi.mock('./long-to-shorts/automation-actions', () => actions);
vi.mock('./publish-actions', () => ({ cancelPublication: actions.cancelPublication, setAsideDraft: actions.setAsideDraft, publishClip: vi.fn(), readDestinations: vi.fn(), readMentions: vi.fn() }));
vi.mock('./hooks-actions', () => ({ burnHooks: actions.burnHooks }));
vi.mock('./editor-actions', () => ({ readEditor: actions.readEditor }));
vi.mock('./clips-actions', () => ({ startFromChannel: vi.fn(), startFromVideo: vi.fn() }));
vi.mock('./google-actions', () => ({ agreeWithGoogle: vi.fn(), stopGoogle: vi.fn() }));
vi.mock('./sample-actions', () => ({ readSample: vi.fn() }));
vi.mock('./takeout-actions', () => ({ startFromArchive: vi.fn() }));

const UNANSWERED = { ok: false, key: 'err.unanswered' };
const UNREAD = { ok: false, key: 'err.notRead' };
const gone = (): Promise<never> => Promise.reject(new TypeError('Failed to fetch'));
const settle = () => new Promise<void>((done) => setTimeout(done, 0));
const is = (type: unknown) => (element: ReactElement) => element.type === type;
const VIEW = { automation: null, sources: [], accounts: [] };

beforeEach(() => {
  vi.stubGlobal('navigator', { onLine: true });
  for (const action of Object.values(actions)) action.mockReset();
  mount();
});

const live = () => render(() => useClipsSource() as never) as unknown as ReturnType<typeof useClipsSource>;

describe("the page's source, when a request never came back", () => {
  it.each([
    ['automation.save', () => live().automation.save({}), actions.saveFullStoryX],
    ['clipsAutomation.save', () => live().clipsAutomation.save({}), actions.saveFullClips],
    ['publishing.cancel', () => live().publishing.cancel('p'), actions.cancelPublication],
    ['publishing.setAside', () => live().publishing.setAside('d'), actions.setAsideDraft],
    ['hooks.burn', () => live().hooks!.burn('r', []), actions.burnHooks],
  ])('%s, a write, answers that it may be done, and tells the tracker', async (_name, ask, action) => {
    action.mockImplementation(gone);
    await expect(ask()).resolves.toMatchObject(UNANSWERED);
    expect(actions.told).toHaveBeenCalledWith('action.unanswered', expect.any(TypeError), expect.anything());
  });

  it.each([
    ['automation.read', () => live().automation.read('i'), actions.readFullStoryX],
    ['clipsAutomation.read', () => live().clipsAutomation.read('i'), actions.readFullClips],
    ['editor.read', () => live().editor!.read(), actions.readEditor],
  ])('%s, a read, says it was not read, and tells the tracker', async (_name, ask, action) => {
    action.mockImplementation(gone);
    await expect(ask()).resolves.toMatchObject(UNREAD);
    expect(actions.told).toHaveBeenCalledWith('action.unanswered', expect.any(TypeError), expect.anything());
  });

  it('hands an answer that came as it came', async () => {
    actions.readFullClips.mockResolvedValue(ok(VIEW));
    await expect(live().clipsAutomation.read('i')).resolves.toEqual(ok(VIEW));
    expect(actions.told).not.toHaveBeenCalled();
  });
});

describe.each([
  ['full automation of clips', FullClipsControls, actions.readFullClips, actions.saveFullClips],
  ['Full StoryX', FullStoryXControls, actions.readFullStoryX, actions.saveFullStoryX],
] as const)('the controls of %s', (_name, Controls, read, save) => {
  const draw = (): ReactNode => render(() => Controls({ installId: 'i' }));

  it('says a read got no answer, and reads again at a press', async () => {
    read.mockImplementationOnce(gone).mockResolvedValue(ok(VIEW));
    draw();
    await settle();

    const failed = draw();
    const said = findAll<{ words: string; onRetry: () => void }>(failed, is(ReadFailed))[0];
    expect(said?.props.words).toBe('err.notRead');
    said!.props.onRetry();
    draw();
    await settle();

    expect(findAll(draw(), is(AutomationHead))).toHaveLength(1);
  });

  it('does not stay busy when a save got no answer', async () => {
    read.mockResolvedValue(ok({ ...VIEW, automation: { enabled: true, sourceAccountId: 'a', settings: { destinations: [] }, rightsAt: 'x' } }));
    save.mockImplementation(gone);
    draw();
    await settle();
    findAll<{ onToggle: (next: boolean) => void }>(draw(), is(AutomationHead))[0]!.props.onToggle(false);
    await settle();

    const head = findAll<{ busy: boolean; problem: string }>(draw(), is(AutomationHead))[0];
    expect(head?.props).toMatchObject({ busy: false, problem: 'err.unanswered' });
  });
});

describe('the writer card', () => {
  it('says a read got no answer, rather than wait for good', async () => {
    actions.readEditor.mockImplementation(gone);
    render(() => WriterCard());
    await settle();

    const words = JSON.stringify(render(() => WriterCard()), (key, value) => (key === '_owner' || key === '_store' ? undefined : value));
    expect(words).toContain('err.notRead');
    expect(words).not.toContain('skeleton');
    expect(words).not.toContain('lts.settings.editor.off');
  });
});

describe('the writer in the publish window', () => {
  it('says a read got no answer, never that the writer is off today', async () => {
    actions.readEditor.mockImplementation(gone);
    const draw = () => render(() => WriterBar({ runId: 'r', clip: 1, platforms: [], onWritten: () => {} }));
    draw();
    await settle();

    const words = JSON.stringify(draw(), (key, value) => (key === '_owner' || key === '_store' ? undefined : value));
    expect(words).toContain('err.notRead');
    expect(words).not.toContain('pub.write.unavailable');
  });
});

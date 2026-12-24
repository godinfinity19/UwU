import { describe, expect, it } from 'vitest';

import type { EngineConnection, WorkflowInstall } from '@/lib/workspace/types';

import { canProcess, hasNoChannel, targetOf } from './add-model';

const connection = (id: string): EngineConnection => ({ id, label: id }) as EngineConnection;
const install = (id: string, connectionId: string): WorkflowInstall =>
  ({ id, connectionId, templateId: 'content-repost', status: 'active' }) as WorkflowInstall;

describe('targetOf', () => {
  const connections = [connection('first'), connection('second')];
  const installs = [install('one', 'first'), install('two', 'second')];

  it('is the chosen connection with its own install, not the first one set up', () => {
    expect(targetOf(connections, installs, 'second')).toEqual({ connection: connections[1], install: installs[1] });
  });

  it('is the first where none was chosen or the chosen one is gone', () => {
    for (const chosen of ['', 'removed']) expect(targetOf(connections, installs, chosen)?.connection.id).toBe('first');
  });

  it('has no install where the chosen connection was never set up, whatever another one holds', () => {
    expect(targetOf(connections, [installs[0]!], 'second')).toEqual({ connection: connections[1], install: null });
  });

  it('is null with no connection at all', () => {
    expect(targetOf([], installs, 'first')).toBeNull();
  });
});

describe('hasNoChannel', () => {
  const account = (platform: 'youtube' | 'facebook', status: 'connected' | 'error') => ({ platform, status }) as never;

  it('is a connected YouTube channel missing from the accounts that were read', () => {
    expect(hasNoChannel({ state: 'read', accounts: [account('facebook', 'connected'), account('youtube', 'error')] })).toBe(true);
    expect(hasNoChannel({ state: 'read', accounts: [account('youtube', 'connected')] })).toBe(false);
  });

  it('is never said of accounts not read', () => {
    expect(hasNoChannel({ state: 'reading' })).toBe(false);
    expect(hasNoChannel({ state: 'unread' })).toBe(false);
  });
});

describe('canProcess', () => {
  const read = { state: 'read', accounts: [] } as const;

  it('starts when there is a video, the accounts were read, and nothing is on its way', () => {
    expect(canProcess(true, read, false)).toBe(true);
    // accounts that could not be read do not hold a person for ever: the server drops what is not theirs
    expect(canProcess(true, { state: 'unread' }, false)).toBe(true);
  });

  it('waits for the accounts to be read', () => {
    expect(canProcess(true, { state: 'reading' }, false)).toBe(false);
  });

  it('waits with no video, and while a start is on its way', () => {
    expect(canProcess(false, read, false)).toBe(false);
    expect(canProcess(true, read, true)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';

import type { Upload } from '@/lib/uploads/upload-model';

import { phaseOf } from './started-phase';

const RUNNING = { status: 'running', isStopping: false, upload: undefined, needed: 'no', isLoaded: true } as const;
const upload = (state: Upload['state']): Upload => ({ runId: 'run-1', name: 'talk.mp4', sizeBytes: 10, received: 4, state, stop: state === 'stopped' ? 'stopped' : null });

describe('what the last screen is about', () => {
  it('is that the run is being stopped, whatever its upload and its file say', () => {
    for (const status of ['queued', 'running'] as const) {
      for (const needed of ['yes', 'no', 'asking', 'unreachable'] as const) {
        for (const sent of [undefined, upload('sending'), upload('stopped'), upload('done')]) {
          expect(phaseOf({ status, isStopping: true, upload: sent, needed, isLoaded: true })).toBe('stopping');
        }
      }
    }
  });

  it('is that it was cancelled once it was', () => {
    expect(phaseOf({ ...RUNNING, status: 'cancelled', isStopping: true, upload: upload('stopped'), needed: 'yes' })).toBe('cancelled');
  });

  it('is the upload while there is one, then the file the run still needs, then the run', () => {
    expect(phaseOf({ ...RUNNING, upload: upload('sending'), needed: 'yes' })).toBe('sending');
    expect(phaseOf({ ...RUNNING, upload: upload('stopped'), needed: 'yes' })).toBe('stopped');
    expect(phaseOf({ ...RUNNING, needed: 'yes' })).toBe('needsFile');
    expect(phaseOf({ ...RUNNING, upload: upload('done') })).toBe('going');
    expect(phaseOf(RUNNING)).toBe('going');
  });

  it('says what it does not know: an answer still to come, one that never came, a run not read yet', () => {
    expect(phaseOf({ ...RUNNING, needed: 'asking' })).toBe('asking');
    expect(phaseOf({ ...RUNNING, needed: 'unreachable' })).toBe('unreachable');
    expect(phaseOf({ ...RUNNING, isLoaded: false })).toBe('asking');
    expect(phaseOf({ ...RUNNING, isLoaded: false, upload: upload('done') })).toBe('going');
  });
});

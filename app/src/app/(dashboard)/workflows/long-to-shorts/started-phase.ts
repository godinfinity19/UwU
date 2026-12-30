import type { FileNeeded } from '@/components/uploads/use-file-needed';
import type { Upload } from '@/lib/uploads/upload-model';
import type { RunStatus } from '@/lib/workspace/types';

/** What the last screen is about: one thing at a time (ADR-173). Pure. */
export type Phase = 'sending' | 'stopped' | 'needsFile' | 'asking' | 'unreachable' | 'going' | 'stopping' | 'cancelled';

export type PhaseFacts = {
  readonly status: RunStatus;
  readonly isStopping: boolean;
  readonly upload: Upload | undefined;
  readonly needed: FileNeeded['state'];
  /** whether the workspace holds the run yet */
  readonly isLoaded: boolean;
};

export function phaseOf({ status, isStopping, upload, needed, isLoaded }: PhaseFacts): Phase {
  // a run that is over, or on its way there, wants no file: neither its upload nor what its server lacks is said
  if (status === 'cancelled') return 'cancelled';
  if (isStopping) return 'stopping';
  if (upload?.state === 'sending') return 'sending';
  if (upload?.state === 'stopped') return 'stopped';
  if (needed === 'yes') return 'needsFile';
  if (needed === 'unreachable') return 'unreachable';
  // a run not read yet: what it needs is not known yet
  if (needed === 'asking' || (!isLoaded && !upload)) return 'asking';
  return 'going';
}

import { useEffect, useRef, useState } from 'react';

import { fail, type Failure } from '@/lib/action-result';
import type { MessageKey } from '@/lib/messages';
import { isFromEarlierBuild } from '@/lib/stale-build';
import type { StartVideo } from '@/lib/templates/content-repost/find';
import type { RunFormat } from '@/lib/templates/content-repost/stories';
import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection } from '@/lib/workspace/types';

import { useClipsSource } from '../clips-source';
import { pressGate } from '../publish/send-model';
import { useUploads } from '../upload/upload-provider';
import { canProcess, hasNoChannel, targetOf } from './add-model';
import { useChoices, videoChoices } from './customise-model';
import type { AccountsState } from './setup-parts';
import type { SampleVideo } from './source-field';
import type { FieldReady } from './source-field-model';

/** What a start answers when the server no longer has the sample's file. */
const SAMPLE_GONE: MessageKey = 'lts.sample.gone';

/**
 * ── One video, from its file to its run ─────────────────────────────────────
 *
 * What the page knows about the one video being added, kept here by the page so it outlasts the band that draws it:
 * the chosen connection's install, the accounts (read once), the choices, the sample, what the field holds, and the
 * start. The field reports what there is to start on; this starts it and begins its upload.
 */
export function useOneVideo({ connections, chosen, mode }: { connections: readonly EngineConnection[]; chosen: string; mode: RunFormat }) {
  const source = useClipsSource();
  const { view, retry } = useWorkspace();
  const uploads = useUploads();
  const target = targetOf(connections, view.data.installs, chosen);
  const install = target?.install ?? null;

  const [accounts, setAccounts] = useState<AccountsState>({ state: 'reading' });
  const [draft, change] = useChoices(install?.id ?? null, mode, accounts);
  const [ready, setReady] = useState<FieldReady | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [starting, setStarting] = useState(false);
  const [sample, setSample] = useState<{ installId: string; video: SampleVideo } | null>(null);
  /** which mounting of the field this is: a started run mounts it afresh, with nothing in it */
  const [fieldTurn, setFieldTurn] = useState(0);
  const startedAs = useRef<{ runId: string; count: number } | null>(null);
  const gate = useRef(pressGate());

  useEffect(() => {
    let wanted = true;
    void source.destinations().then(
      (res) => {
        if (wanted) setAccounts(res.ok ? { state: 'read', accounts: res.value.accounts } : { state: 'unread' });
      },
      (error: unknown) => {
        if (wanted) setAccounts({ state: 'unread' });
        // said on the page as unread; thrown on so the error tracker hears of it
        throw error;
      },
    );
    return () => {
      wanted = false;
    };
  }, [source]);

  // only an install that keeps a sample is asked for it, and another install's answer is never shown
  const sampleInstall = install?.sample ? install.id : null;
  useEffect(() => {
    if (sampleInstall === null) return;
    let wanted = true;
    void source.sample(sampleInstall).then((res) => {
      if (wanted && res.ok && res.value) setSample({ installId: sampleInstall, video: res.value });
    });
    return () => {
      wanted = false;
    };
  }, [sampleInstall, source]);

  const onReady = (next: FieldReady | null): void => {
    setReady(next);
    // another file: what was refused was about the one before it. A field left empty by its sample going is no other
    // file, and the sentence that says the sample went stays
    const sampleWent = failure?.key === SAMPLE_GONE && ready?.kind === 'sample' && next === null;
    if (!sampleWent) setFailure(null);
  };

  const process = (): Promise<void> =>
    gate.current.run(async () => {
      if (!install || !ready || !canProcess(true, accounts, false)) return;
      setFailure(null);
      setStarting(true);
      try {
        const video: StartVideo =
          ready.kind === 'sample' ? { from: 'sample' } : { from: 'file', videoId: ready.video.videoId, accountId: ready.video.accountId, file: ready.facts };
        const res = await source.start(install.id, video, videoChoices(draft));
        if (!res.ok) {
          setFailure(res);
          // the field offers nothing that cannot start: the next press would be refused the same way
          if (res.key === SAMPLE_GONE) setSample(null);
          return;
        }
        // the upload begins from the file already chosen, before anything that holds it can leave
        if (ready.kind === 'file') uploads.start(res.value.runId, ready.file);
        startedAs.current = { runId: res.value.runId, count: draft.count };
        uploads.show(res.value.runId);
        retry();
        setFieldTurn((turn) => turn + 1);
      } catch (error) {
        setFailure(fail(isFromEarlierBuild(error) ? 'err.stale.body' : 'clips.err.engine'));
        // said on the page; thrown on so the error tracker hears of it
        throw error;
      } finally {
        setStarting(false);
      }
    });

  return {
    accounts,
    noChannel: hasNoChannel(accounts),
    find: source.find,
    draft,
    change,
    sample: sample?.installId === sampleInstall ? sample.video : null,
    dropSample: (): void => setSample(null),
    onReady,
    failure,
    clearFailure: (): void => setFailure(null),
    /** there is something to start on and it cannot start yet: the accounts are being read, or a start is on its way */
    busy: ready !== null && !canProcess(true, accounts, starting),
    process,
    fieldTurn,
    /** how many the run this page started was asked for, until the workspace holds it */
    countOf: (runId: string): number | null => (startedAs.current?.runId === runId ? startedAs.current.count : null),
  };
}

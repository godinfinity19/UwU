import { useEffect, useRef, useState } from 'react';

import { fail, type Failure } from '@/lib/action-result';
import type { MessageKey } from '@/lib/messages';
import { isFromEarlierBuild } from '@/lib/stale-build';
import type { PickedVideo, StartVideo, VideoChoices } from '@/lib/templates/content-repost/find';
import type { RunFormat } from '@/lib/templates/content-repost/stories';
import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection } from '@/lib/workspace/types';

import { useClipsSource } from '../clips-source';
import { pressGate } from '../publish/send-model';
import { useUploads } from '@/components/uploads/upload-provider';
import { canProcess, hasNoChannel, targetOf } from './add-model';
import { useChoices, videoChoices } from './customise-model';
import type { AccountsState } from './setup-parts';
import type { SampleVideo } from './source-field';
import type { FieldReady, KeptState } from './source-field-model';

/** What a start answers when the server no longer has the sample's file. */
const SAMPLE_GONE: MessageKey = 'lts.sample.gone';
/** What it answers when a run of the video still waits or works: the page asks the person whether to start another. */
const ALREADY_RUNNING: MessageKey = 'clips.err.alreadyRunning';

/** What it answers when Google may not hand the channel's videos over yet: the page says what that takes, and asks. */
const NOT_AGREED: MessageKey = 'google.why.grant-ended';

/** One start as it was pressed. Its question holds it whole: the word given for one video never starts another. */
type Start = { readonly installId: string; readonly video: StartVideo | { readonly from: 'channel'; readonly picked: PickedVideo }; readonly choices: VideoChoices; readonly file: File | null; readonly title: string };

/**
 * ── One video, from its file to its run ─────────────────────────────────────
 *
 * What the page knows about the one video being added, kept here by the page so it outlasts the band that draws it:
 * the chosen connection's install, the accounts (read once), the choices, the sample, what the field holds, a video
 * named before its file, and the start. The field reports what there is to start on; this starts it and begins its upload. A video that already has a
 * run is a question the page asks in a window of its own, and only the person's press there starts another.
 */
export function useOneVideo({
  connections,
  chosen,
  mode,
  first,
  fromGoogle,
  onWaiting,
}: {
  connections: readonly EngineConnection[];
  chosen: string;
  mode: RunFormat;
  /** a video the page opens with: the one the person came back from Google for; null otherwise */
  first: KeptState | null;
  /** whether its person is offered a video's file from Google (`useFromGoogle`) */
  fromGoogle: boolean;
  /** a picked video was taken: it waits for Google, and its run starts by itself */
  onWaiting: () => void;
}) {
  const source = useClipsSource();
  const { view, retry } = useWorkspace();
  const uploads = useUploads();
  const target = targetOf(connections, view.data.installs, chosen);
  const install = target?.install ?? null;

  const [accounts, setAccounts] = useState<AccountsState>({ state: 'reading' });
  const [draft, change] = useChoices(install?.id ?? null, mode, accounts);
  const [ready, setReady] = useState<FieldReady | null>(null);
  /** a video named before its file, or picked: the field leaves with its tab, and opens on it again */
  const [kept, keep] = useState<KeptState | null>(first);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [starting, setStarting] = useState(false);
  const [question, setQuestion] = useState<Start | null>(null);
  /** the picked video Google may not hand over yet */
  const [consent, setConsent] = useState<PickedVideo | null>(null);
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

  /** The field mounted afresh, with nothing in it. */
  const clearField = (): void => {
    keep(null);
    setFieldTurn((turn) => turn + 1);
  };

  /** What the field holds, as a start; null while there is nothing that can start. */
  const startOf = (): Start | null => {
    if (!install || !ready || !canProcess(true, accounts, false)) return null;
    const shared = { installId: install.id, choices: videoChoices(draft) };
    if (ready.kind === 'sample') return { ...shared, video: { from: 'sample' }, file: null, title: sample?.video.title || sample?.video.fileName || '' };
    if (ready.kind === 'picked') return { ...shared, video: { from: 'channel', picked: ready.video }, file: null, title: ready.video.title };
    const { video, facts, file } = ready;
    return { ...shared, video: { from: 'file', videoId: video.videoId, accountId: video.accountId, file: facts }, file, title: video.title || facts.name };
  };

  const send = async (start: Start, evenIfRunning: boolean): Promise<void> => {
    setFailure(null);
    setStarting(true);
    try {
      const choices = evenIfRunning ? { ...start.choices, evenIfRunning } : start.choices;
      const res = start.video.from === 'channel' ? await source.google.start(start.installId, start.video.picked.rowId, choices) : await source.start(start.installId, start.video, choices);
      if (!res.ok) {
        // the word was given already: the same answer again is a refusal like any other, never the question again
        if (res.key === ALREADY_RUNNING && !evenIfRunning) {
          setQuestion(start);
          return;
        }
        if (res.key === NOT_AGREED && start.video.from === 'channel') {
          setConsent(start.video.picked);
          return;
        }
        setFailure(res);
        // the field offers nothing that cannot start: the next press would be refused the same way
        if (res.key === SAMPLE_GONE) setSample(null);
        return;
      }
      if ('jobId' in res.value) {
        onWaiting();
        clearField();
        return;
      }
      // the upload begins from the file already chosen, before anything that holds it can leave
      if (start.file) uploads.start(res.value.runId, start.file);
      startedAs.current = { runId: res.value.runId, count: start.choices.count };
      uploads.show(res.value.runId);
      retry();
      clearField();
    } catch (error) {
      setFailure(fail(isFromEarlierBuild(error) ? 'err.stale.body' : 'err.unanswered'));
      // said on the page; thrown on so the error tracker hears of it
      throw error;
    } finally {
      setStarting(false);
      // it leaves as the run's window comes, which would open as a window over it otherwise, with a way back to it
      if (evenIfRunning) setQuestion(null);
    }
  };

  const process = (): Promise<void> =>
    gate.current.run(async () => {
      const start = startOf();
      if (start) await send(start, false);
    });

  const startAnyway = (): Promise<void> =>
    gate.current.run(async () => {
      if (question) await send(question, true);
    });

  return {
    accounts,
    noChannel: hasNoChannel(accounts),
    find: source.find,
    readLink: (link: string) => source.readLink(link, fromGoogle),
    checkFile: source.checkFile,
    draft,
    change,
    sample: sample?.installId === sampleInstall ? sample.video : null,
    dropSample: (): void => setSample(null),
    onReady,
    kept,
    keep,
    failure,
    clearFailure: (): void => setFailure(null),
    /** there is something to start on and it cannot start yet: the accounts are being read, or a start is on its way */
    busy: ready !== null && !canProcess(true, accounts, starting),
    process,
    /** what the runs pulled from an archive are started with: the field's own install and choices */
    pull: { installId: install?.id ?? null, choices: videoChoices(draft), canStart: canProcess(true, accounts, false) },
    /** the title of a video that already has a run, while the person is asked whether to start another; null otherwise */
    alreadyRunning: question?.title ?? null,
    startAnyway,
    dismissAlreadyRunning: (): void => setQuestion(null),
    /** the picked video the person is asked to let Google hand over; null otherwise */
    consent,
    dismissConsent: (): void => setConsent(null),
    fieldTurn,
    /** how many the run this page started was asked for, until the workspace holds it */
    countOf: (runId: string): number | null => (startedAs.current?.runId === runId ? startedAs.current.count : null),
  };
}

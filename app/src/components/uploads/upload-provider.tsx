'use client';

import { usePathname } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';

import { LONG_TO_SHORTS_PATH } from '@/lib/templates/pages';

import type { ByteSource } from '@/lib/templates/content-repost/source-file';

import { uploadSource, type UploadEnd } from '@/lib/uploads/source-upload';
import { isSending, uploadsReducer, type Upload } from '@/lib/uploads/upload-model';
import { wayTo } from '@/lib/uploads/way';

/**
 * ── The uploads of this tab, above the pages (ADR-173) ───────────────────────
 *
 * A run's file is sent from here (`source-upload.ts`, the one sender), so it goes on when its window closes or the
 * person moves to another page of the dashboard: nothing is aborted by a page leaving. The files and the controllers
 * live in refs; what a screen draws is the reducer's list. Closing the tab asks first while anything is being sent.
 * Another organisation's runs are not these, so a change of `scope` stops and drops them all.
 *
 * With `initial` (the design preview) no network is used.
 */

/** What a tab can send: a file the person picked, or a video unpacked from their archive as it goes. */
export type UploadFile = ByteSource & { readonly name: string };

export type AskedFile = 'whole' | 'missing' | 'unreachable';

export type UploadsInitial = {
  readonly uploads: readonly Upload[];
  readonly shown: string | null;
  /** what the preview answers about a run's file instead of asking its server */
  readonly asked?: Readonly<Record<string, AskedFile>>;
};

export type Uploads = {
  readonly uploads: readonly Upload[];
  /** the run whose upload window is open, or null */
  readonly shown: string | null;
  readonly show: (runId: string | null) => void;
  /** send `file` to its run; a file of another size than `expectedBytes` is said to be another, and nothing is sent */
  readonly start: (runId: string, file: UploadFile, expectedBytes?: number) => Promise<UploadEnd>;
  readonly stop: (runId: string) => void;
  /** the run takes no file any more: what is still being sent stops, and the tab forgets the file */
  readonly letGo: (runId: string) => void;
  readonly resume: (runId: string) => void;
  /** whether this tab has the run's file, so it can go on without the person choosing it again */
  readonly holds: (runId: string) => boolean;
  readonly uploadOf: (runId: string) => Upload | undefined;
};

const nothing = (): void => undefined;

/** Outside a provider nothing is being sent and nothing can be. */
const INERT: Uploads = {
  uploads: [],
  shown: null,
  show: nothing,
  start: () => Promise.resolve({ ok: false, stop: 'refused' }),
  stop: nothing,
  letGo: nothing,
  resume: nothing,
  holds: () => false,
  uploadOf: () => undefined,
};

const UploadsCtx = createContext<Uploads>(INERT);
const AskedCtx = createContext<Readonly<Record<string, AskedFile>> | undefined>(undefined);
const NONE_ASKED: Readonly<Record<string, AskedFile>> = {};

export function UploadProvider({ children, initial, scope }: { children: ReactNode; initial?: UploadsInitial; scope?: string }) {
  const [uploads, dispatch] = useReducer(uploadsReducer, initial?.uploads ?? []);
  const [shown, setShown] = useState<string | null>(initial?.shown ?? null);
  const files = useRef(new Map<string, UploadFile>());
  const stoppers = useRef(new Map<string, AbortController>());
  const scoped = useRef(scope);
  const isPreview = initial !== undefined;

  const send = useCallback(
    (runId: string, file: UploadFile): Promise<UploadEnd> => {
      stoppers.current.get(runId)?.abort();
      const stopper = new AbortController();
      stoppers.current.set(runId, stopper);
      files.current.set(runId, file);
      dispatch({ type: 'started', runId, name: file.name, sizeBytes: file.size });
      if (isPreview) return new Promise(() => undefined);
      // an upload replaced or dropped says nothing more
      const isCurrent = (): boolean => stoppers.current.get(runId) === stopper;
      return uploadSource(file, wayTo(runId), {
        signal: stopper.signal,
        onProgress: (received) => {
          if (isCurrent()) dispatch({ type: 'progress', runId, received });
        },
      }).then((end) => {
        if (isCurrent()) dispatch({ type: 'ended', runId, stop: end.ok ? null : end.stop });
        return end;
      });
    },
    [isPreview],
  );

  const start = useCallback(
    (runId: string, file: UploadFile, expectedBytes?: number): Promise<UploadEnd> => {
      if (expectedBytes === undefined || expectedBytes === file.size) return send(runId, file);
      stoppers.current.get(runId)?.abort();
      stoppers.current.delete(runId);
      files.current.delete(runId);
      dispatch({ type: 'started', runId, name: file.name, sizeBytes: file.size });
      dispatch({ type: 'ended', runId, stop: 'other-file' });
      return Promise.resolve({ ok: false, stop: 'other-file' });
    },
    [send],
  );

  const stop = useCallback(
    (runId: string) => {
      stoppers.current.get(runId)?.abort();
      // no sender runs in the preview, so nothing else would end it
      if (isPreview) dispatch({ type: 'ended', runId, stop: 'stopped' });
    },
    [isPreview],
  );

  const letGo = useCallback((runId: string) => {
    const stopper = stoppers.current.get(runId);
    // forgotten before it is stopped, so the sender's own end is not listed as an upload that can go on
    stoppers.current.delete(runId);
    files.current.delete(runId);
    stopper?.abort();
    dispatch({ type: 'dismissed', runId });
  }, []);

  const resume = useCallback(
    (runId: string) => {
      const file = files.current.get(runId);
      if (file) void send(runId, file);
    },
    [send],
  );

  useEffect(() => {
    if (scoped.current === scope) return;
    scoped.current = scope;
    stoppers.current.forEach((stopper) => stopper.abort());
    stoppers.current.clear();
    files.current.clear();
    uploads.forEach((upload) => dispatch({ type: 'dismissed', runId: upload.runId }));
    setShown(null);
  }, [scope, uploads]);

  const pathname = usePathname();
  const lastPath = useRef(pathname);
  useEffect(() => {
    // only Long to Shorts draws the window: leaving that page closes it, so coming back does not open it again
    if (lastPath.current === LONG_TO_SHORTS_PATH && pathname !== LONG_TO_SHORTS_PATH) setShown(null);
    lastPath.current = pathname;
  }, [pathname]);

  const sending = isSending(uploads);
  useEffect(() => {
    if (!sending) return undefined;
    const ask = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      // older browsers ask only when this is set
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [sending]);

  const value = useMemo<Uploads>(
    () => ({
      uploads,
      shown,
      show: setShown,
      start,
      stop,
      letGo,
      resume,
      holds: (runId) => files.current.has(runId),
      uploadOf: (runId) => uploads.find((upload) => upload.runId === runId),
    }),
    [uploads, shown, start, stop, letGo, resume],
  );

  return (
    <AskedCtx.Provider value={initial ? (initial.asked ?? NONE_ASKED) : undefined}>
      <UploadsCtx.Provider value={value}>{children}</UploadsCtx.Provider>
    </AskedCtx.Provider>
  );
}

export function useUploads(): Uploads {
  return useContext(UploadsCtx);
}

/** The preview's own answers about runs' files; undefined on a real page, which asks the server. */
export function useAskedFiles(): Readonly<Record<string, AskedFile>> | undefined {
  return useContext(AskedCtx);
}

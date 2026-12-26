'use client';

import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import { emitMascotEvent } from '@/components/uwu/useMascot';
import type { UwuState } from '@/components/uwu/Uwu';
import { nowInstant, setNow } from '@/lib/now';
import { deriveWorkspace, type WorkspaceView } from '@/lib/workspace/derive';
import type { WorkspaceData } from '@/lib/workspace/types';

/**
 * The dashboard's client store — `useWorkspace()`.
 *
 *  · `data` is a prop, loaded once per request by the Server Component layout.
 *    Nothing fetches in here; the rules stay pure and the network stays on the
 *    server.
 *  · `stateOf()` is derived, never chosen: a section is `empty` when the thing
 *    it renders has no rows, so a workspace with nothing in it is never a grid
 *    of zeroes, and every empty state is reachable without a review harness.
 *  · `retry()` is a real refetch — `router.refresh()` re-runs the layout.
 */

export type SectionState = 'ready' | 'loading' | 'empty';

export type Section = 'engines' | 'workflows' | 'runs' | 'servers' | 'activity';

export type Overlay =
  | { kind: 'none' }
  | { kind: 'invite' }
  | {
      kind: 'confirm';
      title: string;
      body: string;
      confirmLabel: string;
      tone: 'danger' | 'neutral';
      onConfirm: () => void | Promise<void>;
    };

export type ToastTone = 'ok' | 'bad' | 'info';
export type Toast = { id: number; tone: ToastTone; text: string };

type Store = {
  view: WorkspaceView;
  stateOf: (section: Section) => SectionState;
  retry: () => void;
  dropped: number;
  /** a read came back missing or failed — the details are in the server log, never on the page (ADR-087) */
  incomplete: boolean;
  /** the engine connections could not be read: an engine may be connected though none is here */
  connectionsUnread: boolean;
  /** the installs could not be read: a workflow may be set up though none is here */
  installsUnread: boolean;
  /** the runs could not be read: a video may have been made though none is here */
  runsUnread: boolean;
  /** the managed servers could not be read: one may exist though none is here */
  serversUnread: boolean;

  overlay: Overlay;
  openOverlay: (o: Overlay) => void;
  closeOverlay: () => void;

  activityOpen: boolean;
  setActivityOpen: (open: boolean) => void;

  toasts: Toast[];
  toast: (tone: ToastTone, text: string) => void;
  dismissToast: (id: number) => void;
};

const Ctx = createContext<Store | null>(null);

const TOAST_DISMISS_MS = 6_000;
const REFRESH_SETTLE_MS = 800;

const MASCOT_STATE: Record<ToastTone, UwuState> = { ok: 'success', bad: 'problem', info: 'results' };

export function WorkspaceProvider({
  data,
  dropped = 0,
  incomplete = false,
  connectionsUnread = false,
  installsUnread = false,
  runsUnread = false,
  serversUnread = false,
  loadedAt,
  children,
}: {
  data: WorkspaceData;
  dropped?: number;
  incomplete?: boolean;
  connectionsUnread?: boolean;
  installsUnread?: boolean;
  runsUnread?: boolean;
  serversUnread?: boolean;
  /** when the server took this snapshot — pins every relative label to it */
  loadedAt?: string;
  children: ReactNode;
}) {
  // In the render body on purpose: the derivation below reads it synchronously,
  // so the first client paint agrees with the server markup (see lib/now.ts).
  if (loadedAt) setNow(loadedAt);

  const router = useRouter();
  const [overlay, setOverlay] = useState<Overlay>({ kind: 'none' });
  const [activityOpen, setActivityOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState(false);

  const view = useMemo(() => deriveWorkspace(data, nowInstant()), [data]);

  const stateOf = useCallback(
    (section: Section): SectionState => {
      if (pending) return 'loading';
      switch (section) {
        case 'engines':
          return view.data.connections.length === 0 ? 'empty' : 'ready';
        case 'workflows':
          return view.installs.all.length === 0 ? 'empty' : 'ready';
        case 'runs':
          return view.data.runs.length === 0 ? 'empty' : 'ready';
        case 'servers':
          return view.servers.all.length === 0 ? 'empty' : 'ready';
        case 'activity':
          return view.runs.running.length === 0 && view.alerts.length === 0 ? 'empty' : 'ready';
      }
    },
    [pending, view],
  );

  const retry = useCallback(() => {
    setPending(true);
    router.refresh();
    // refresh() has no promise to await; settle on the next tick so a failed
    // refresh never leaves the page skeletonised.
    window.setTimeout(() => setPending(false), REFRESH_SETTLE_MS);
  }, [router]);

  const toast = useCallback((tone: ToastTone, text: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((list) => [...list, { id, tone, text }]);
    emitMascotEvent({ state: MASCOT_STATE[tone], durationMs: tone === 'bad' ? 5000 : 4200, message: text });
    // Success withdraws itself; failure stays until it is acknowledged.
    if (tone !== 'bad') {
      window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), TOAST_DISMISS_MS);
    }
  }, []);

  const value = useMemo<Store>(
    () => ({
      view,
      stateOf,
      retry,
      dropped,
      incomplete,
      connectionsUnread,
      installsUnread,
      runsUnread,
      serversUnread,
      overlay,
      openOverlay: setOverlay,
      closeOverlay: () => setOverlay({ kind: 'none' }),
      activityOpen,
      setActivityOpen,
      toasts,
      toast,
      dismissToast: (id: number) => setToasts((list) => list.filter((t) => t.id !== id)),
    }),
    [view, stateOf, retry, dropped, incomplete, connectionsUnread, installsUnread, runsUnread, serversUnread, overlay, activityOpen, toasts, toast],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkspace(): Store {
  const v = useContext(Ctx);
  if (!v) throw new Error('useWorkspace must be used inside <WorkspaceProvider>');
  return v;
}

export function useView(): WorkspaceView {
  return useWorkspace().view;
}

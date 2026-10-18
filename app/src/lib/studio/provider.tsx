/**
 * The real client store — the dashboard's `useStudio()`.
 *
 * It keeps the demo store's interface **exactly**, which is the whole point: every
 * transplanted component (the rail, the chrome, the overlays, the fourteen
 * overview containers) binds to this contract, so they work unchanged on live
 * rows. What changed is where the data comes from and what the harness bits mean.
 *
 * Differences from `_demo/store.tsx`, all deliberate:
 *
 *  · **`data` is a prop, not a seed.** A Server Component loads it once per
 *    request through `loadStudioData()` and passes it down. There is no fetching
 *    in here — the rules stay pure and the network stays on the server.
 *
 *  · **No `Scenario`.** The demo store carried a review harness that could force
 *    every container into a chosen state. Nothing outside the reference
 *    `StatePlayground` (deliberately not copied) used it, and a switch that
 *    fabricates an outage has no business in production.
 *
 *  · **`stateOf()` is derived, not chosen.** Each section reports `empty` when the
 *    thing it renders genuinely has no rows. That is what keeps the design's own
 *    rule — a workspace with no data is never a grid of zeroes — true on real
 *    data, and it is why the empty states are reachable without a harness.
 *
 *  · **`retry()` is a real refetch.** `router.refresh()` re-runs the Server
 *    Component, so the button does what it says instead of resolving on a timer.
 */
'use client';

import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import { emitMascotEvent } from '@/components/uwu/useMascot';
import { setNow } from '@/lib/now';
import { deriveStudio, type StudioView } from '@/lib/studio/derive';
import type { Clip, Platform, StudioData } from '@/lib/types';

export type SectionState = 'ready' | 'loading' | 'empty' | 'error' | 'partial';

/**
 * `costs` is added to the reference's list. In the design source the cost card
 * rendered unconditionally, which was safe against a seed that always had usage
 * rows — against a real workspace that has not recorded any yet it would print
 * "actual monthly cost: $0", the exact wall-of-zeroes the contract forbids.
 */
export type Section =
  | 'hero'
  | 'kpis'
  | 'trend'
  | 'platforms'
  | 'pipeline'
  | 'calendar'
  | 'analytics'
  | 'goals'
  | 'opportunities'
  | 'ideas'
  | 'sources'
  | 'activity'
  | 'costs';

export type Overlay =
  | { kind: 'none' }
  | { kind: 'publish'; clip: Clip }
  | { kind: 'platform'; platform: Platform }
  | { kind: 'appConfig'; platform: Platform }
  | { kind: 'manualUrl' }
  | { kind: 'invite' }
  | {
      kind: 'confirm';
      title: string;
      body: string;
      confirmLabel: string;
      tone: 'danger' | 'neutral';
      onConfirm: () => void;
    };

export type Toast = { id: number; tone: 'ok' | 'bad' | 'info'; text: string };

type Store = {
  view: StudioView;
  stateOf: (section: Section) => SectionState;
  retry: () => void;
  /** rows the loader discarded because they could not satisfy the contract */
  dropped: number;
  /** collections reading empty because their table is not migrated yet */
  degraded: string[];

  overlay: Overlay;
  openOverlay: (o: Overlay) => void;
  closeOverlay: () => void;

  activityOpen: boolean;
  setActivityOpen: (open: boolean) => void;

  toasts: Toast[];
  toast: (tone: Toast['tone'], text: string) => void;
  dismissToast: (id: number) => void;
};

const Ctx = createContext<Store | null>(null);

/**
 * A workspace nobody has set up yet — no source has been pasted, no clip exists,
 * and no platform is connected. All three, not any one: an owner who connected
 * TikTok and stopped is past the first run, and showing them the setup hero again
 * would lose the work they did.
 */
export function isFirstRun(data: StudioData): boolean {
  return (
    data.sources.length === 0 &&
    data.clips.length === 0 &&
    data.connections.every((c) => c.status !== 'connected')
  );
}

const TOAST_DISMISS_MS = 6_000;

export function StudioProvider({
  data,
  dropped = 0,
  degraded = [],
  loadedAt,
  children,
}: {
  data: StudioData;
  dropped?: number;
  degraded?: string[];
  /** when the server took this snapshot — pins every relative label to it */
  loadedAt?: string;
  children: ReactNode;
}) {
  /**
   * Pin the instant BEFORE the render that derives from it.
   *
   * Deliberately in the render body, not an effect: `deriveStudio` runs in the
   * `useMemo` a few lines down, and an effect fires after that — so the first
   * paint would use the process-start fallback and then silently disagree with
   * the server's markup. A React render pass is synchronous, so nothing can
   * interleave between this call and the memo that reads it. See `lib/now.ts`.
   */
  if (loadedAt) setNow(loadedAt);

  const router = useRouter();
  const [overlay, setOverlay] = useState<Overlay>({ kind: 'none' });
  const [activityOpen, setActivityOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState(false);

  const firstRun = useMemo(() => isFirstRun(data), [data]);
  const view = useMemo(
    () => deriveStudio(data, { firstRun, panelOpen: activityOpen }),
    [data, firstRun, activityOpen],
  );

  /**
   * Emptiness is a fact about the rows, so it is read off the derivation rather
   * than tracked as a flag. A card cannot forget to check, and it cannot claim
   * data it does not have.
   */
  const stateOf = useCallback(
    (section: Section): SectionState => {
      if (pending) return 'loading';

      switch (section) {
        // R6 — the hero renders its own setup state; it is never blank.
        case 'hero':
          return 'ready';
        case 'kpis':
          return view.clips.total === 0 && view.publishing.publishedPosts === 0 ? 'empty' : 'ready';
        case 'trend':
          return view.publishing.trend.every((n) => n === 0) ? 'empty' : 'ready';
        case 'platforms':
          return view.connections.connected.length === 0 && view.publishing.publishedPosts === 0
            ? 'empty'
            : 'ready';
        case 'pipeline':
          return view.clips.total === 0 ? 'empty' : 'ready';
        case 'calendar':
          return view.calendar.size === 0 ? 'empty' : 'ready';
        case 'analytics':
          return view.publishing.publishedPosts === 0 ? 'empty' : 'ready';
        case 'goals':
          return view.goals.length === 0 ? 'empty' : 'ready';
        // The plan is a ladder, not a query result: `derivePlan` returns the same
        // steps for every workspace and only their states differ, so `empty` is a
        // state this section cannot reach. Loading and error still answer for the
        // request itself, which is why the section stays in the union.
        case 'opportunities':
          return 'ready';
        case 'ideas':
          return view.data.ideas.length === 0 ? 'empty' : 'ready';
        case 'sources':
          return view.sources.all.length === 0 ? 'empty' : 'ready';
        case 'activity':
          return view.data.runs.length === 0 ? 'empty' : 'ready';
        // Both halves have to be absent: a stack with tools marked in-use still
        // has a floor and a ceiling worth showing before any usage is metered.
        case 'costs':
          return view.data.usage.length === 0 && view.costs.inUse.length === 0 ? 'empty' : 'ready';
        default:
          return 'ready';
      }
    },
    [pending, view],
  );

  /**
   * A real refetch. `router.refresh()` re-runs the Server Component that loaded
   * the data; `pending` drives the skeletons in the meantime so the retry button
   * visibly does something.
   */
  const retry = useCallback(() => {
    setPending(true);
    router.refresh();
    // refresh() resolves without a promise we can await; clear on the next tick
    // so a failed refresh does not leave the page skeletonised forever.
    window.setTimeout(() => setPending(false), 800);
  }, [router]);

  const toast = useCallback((tone: Toast['tone'], text: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((list) => [...list, { id, tone, text }]);
    const lower = text.toLowerCase();
    const state =
      tone === 'bad'
        ? lower.includes('n8n')
          ? 'n8n_problem'
          : lower.includes('zapier')
            ? 'zapier_problem'
            : lower.includes('albato')
              ? 'albato_problem'
              : lower.includes('pipeline') || lower.includes('process') || lower.includes('clip')
                ? 'factory_problem'
                : 'problem'
        : tone === 'info'
          ? 'results'
          : lower.includes('pay') || lower.includes('upgrade') || lower.includes('plan')
            ? 'payment_done'
            : lower.includes('connect') || lower.includes('oauth')
              ? 'connect_accounts'
              : lower.includes('publish') || lower.includes('schedule')
                ? 'project_success'
                : 'success';
    emitMascotEvent({
      state,
      durationMs: tone === 'bad' ? 5000 : 4200,
      message: text,
    });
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
      degraded,
      overlay,
      openOverlay: setOverlay,
      closeOverlay: () => setOverlay({ kind: 'none' }),
      activityOpen,
      setActivityOpen,
      toasts,
      toast,
      dismissToast: (id: number) => setToasts((list) => list.filter((t) => t.id !== id)),
    }),
    [view, stateOf, retry, dropped, degraded, overlay, activityOpen, toasts, toast],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStudio(): Store {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStudio must be used inside <StudioProvider>');
  return v;
}

export function useView(): StudioView {
  return useStudio().view;
}

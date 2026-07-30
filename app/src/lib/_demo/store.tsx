/**
 * ⚠️ DEMO DATA / DEMO LOGIC — NOT the application's data layer.
 *
 * This file arrived with the transplanted design system. It exists so the landing
 * page's hero can render a miniature dashboard with live-looking numbers, and so
 * the shell components have something to bind to. Every number it produces is
 * invented.
 *
 * The REAL data layer is Supabase, reached from Server Components and Server
 * Actions via app/src/lib/data/* and app/src/lib/supabase/*. If you are looking
 * for clips, posts, sources or settings, this is not it.
 *
 * Never import this from a dashboard route.
 */
'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { SEED } from '@/lib/_demo/seed';
import { deriveStudio, type StudioView } from '@/lib/studio/derive';
import type { Clip, Platform, StudioData } from '@/lib/types';

/**
 * The client store, plus the review harness.
 *
 * `Scenario` is not a product surface — it is a set of switches over the *inputs
 * the rules read*, so every state in the product can be reached and watched
 * propagating rather than screenshotted in isolation. Flipping the TikTok token
 * here raises a hero alert, blocks a platform in the publish sheet and outlines
 * a badge on the connections page, because all three read the same derivation.
 */

export type SectionState = 'ready' | 'loading' | 'empty' | 'error' | 'partial';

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
  | 'activity';

export type Scenario = {
  /** the §6 four states, applied to every container at once */
  render: SectionState;
  /** R6 — a workspace with nothing in it yet */
  firstRun: boolean;
  /** R4 — the automation spine */
  n8n: 'online' | 'no-workflow' | 'offline';
  /** R2 — one connection, and everything downstream of it */
  tiktok: 'valid' | 'expired';
  /** clears the approved backlog so the opportunity engine goes quiet */
  backlog: 'full' | 'clear';
  /** drops metrics below the sample floor so best-time falls back to defaults */
  metrics: 'rich' | 'sparse';
};

export const DEFAULT_SCENARIO: Scenario = {
  render: 'ready',
  firstRun: false,
  n8n: 'online',
  tiktok: 'expired',
  backlog: 'full',
  metrics: 'rich',
};

/** the scenario projected onto the data, before anything is derived */
export function applyScenario(base: StudioData, s: Scenario): StudioData {
  let data: StudioData = base;

  if (s.firstRun) {
    return {
      ...data,
      sources: [],
      clips: [],
      posts: [],
      runs: [],
      connections: data.connections.map((c) => ({
        ...c,
        status: 'disconnected' as const,
        accountName: null,
        connectedAt: null,
        expiresAt: null,
        blockedBy: {
          reasonKey: 'blk.notConnected',
          reasonParams: { name: `platform.${c.platform}` },
          fixHref: '/connections',
          fixLabelKey: 'action.connect',
        },
      })),
      n8n: { ...data.n8n, connected: false, workflowInstalled: false, lastPulse: null, failedRuns: 0 },
    };
  }

  if (s.n8n !== 'online') {
    data = {
      ...data,
      n8n: {
        ...data.n8n,
        connected: s.n8n === 'no-workflow',
        workflowInstalled: false,
        lastPulse: s.n8n === 'offline' ? null : data.n8n.lastPulse,
      },
    };
  }

  if (s.tiktok === 'valid') {
    data = {
      ...data,
      connections: data.connections.map((c) =>
        c.platform === 'tiktok'
          ? { ...c, status: 'connected' as const, blockedBy: null, expiresAt: new Date(Date.now() + 6e8).toISOString() }
          : c,
      ),
    };
  }

  if (s.backlog === 'clear') {
    data = {
      ...data,
      clips: data.clips.map((c) => (c.status === 'approved' ? { ...c, status: 'scheduled' as const } : c)),
    };
  }

  if (s.metrics === 'sparse') {
    data = {
      ...data,
      posts: data.posts.map((p, i) => (i % 9 === 0 ? p : { ...p, likes: null, comments: null, views: null })),
    };
  }

  return data;
}

/* ── overlays ────────────────────────────────────────────────────────────── */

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
  scenario: Scenario;
  setScenario: (patch: Partial<Scenario>) => void;
  stateOf: (section: Section) => SectionState;
  retry: () => void;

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

export function StudioProvider({ children }: { children: ReactNode }) {
  const [scenario, setScenarioState] = useState<Scenario>(DEFAULT_SCENARIO);
  const [overlay, setOverlay] = useState<Overlay>({ kind: 'none' });
  const [activityOpen, setActivityOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [toastSeq, setToastSeq] = useState(0);

  const data = useMemo(() => applyScenario(SEED, scenario), [scenario]);
  const view = useMemo(
    () => deriveStudio(data, { firstRun: scenario.firstRun, panelOpen: activityOpen }),
    [data, scenario.firstRun, activityOpen],
  );

  const setScenario = useCallback((patch: Partial<Scenario>) => {
    setScenarioState((prev) => ({ ...prev, ...patch }));
  }, []);

  /**
   * Every container reads its state from here rather than owning a boolean, so
   * the harness can put all of them into the same state at once and the four
   * §6 states stay reachable in every build — not just in the one where someone
   * remembered to wire a flag.
   */
  const stateOf = useCallback(
    (section: Section): SectionState => {
      if (scenario.render === 'ready') return 'ready';
      // the hero is never blank: R6 owns its own empty
      if (section === 'hero' && scenario.render === 'empty') return 'ready';
      return scenario.render;
    },
    [scenario.render],
  );

  const retry = useCallback(() => {
    setScenarioState((prev) => ({ ...prev, render: 'loading' }));
    // a real retry is a refetch; here it resolves on the next frame budget
    window.setTimeout(() => setScenarioState((prev) => ({ ...prev, render: 'ready' })), 620);
  }, []);

  const toast = useCallback(
    (tone: Toast['tone'], text: string) => {
      setToastSeq((n) => {
        const id = n + 1;
        setToasts((list) => [...list, { id, tone, text }]);
        // success withdraws itself; failure stays until it is acknowledged
        if (tone !== 'bad') window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 6_000);
        return id;
      });
    },
    [],
  );

  const value = useMemo<Store>(
    () => ({
      view,
      scenario,
      setScenario,
      stateOf,
      retry,
      overlay,
      openOverlay: setOverlay,
      closeOverlay: () => setOverlay({ kind: 'none' }),
      activityOpen,
      setActivityOpen,
      toasts,
      toast,
      dismissToast: (id: number) => setToasts((list) => list.filter((t) => t.id !== id)),
    }),
    [view, scenario, setScenario, stateOf, retry, overlay, activityOpen, toasts, toast],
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

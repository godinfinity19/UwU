'use client';

import { useEffect, useRef, useState } from 'react';

import { fail, isFailure, type Failure } from '@/lib/action-result';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import type { Translator } from '@/lib/i18n';
import { useT } from '@/lib/prefs';
import { Button } from '@/components/ui/Button';

import type { HooksView } from './clips-actions';
import { failureOf, plainWords } from './clips-model';
import { useClipsSource } from './clips-source';
import { writeHooks } from './hooks-model';

/**
 * ── A stories run's hook lines, from its gallery (ADR-141 #3) ────────────────
 *
 * "Add the hooks" above a stories run's gallery: the writer is asked for each story's line in turn (`writeHooks`:
 * a busy writer is waited on, then the story takes the plain line), the lines go to the burn on the customer's server
 * (`burnHooks`), and while the burn waits or works the gallery is read again every few seconds; once it succeeds the
 * route serves the burned stories under the same names, and the cards play them. One line under the button says
 * where it stands. A person who may not start a run sees none of it.
 */

/** How often a burn at work is asked about while its gallery is open. */
const BURN_POLL_MS = 5_000;

type Phase = { readonly kind: 'idle' } | { readonly kind: 'writing'; readonly at: number } | { readonly kind: 'sending' };

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type Standing = { readonly phase: Phase; readonly hooks: HooksView | null; readonly failure: Failure | null; readonly noWriter: boolean; readonly total: number };

/** The one line that says where the hooks stand, or nothing before they were ever asked for. */
function sayingOf(t: Translator, { phase, hooks, failure, noWriter, total }: Standing): string {
  if (phase.kind === 'writing') return t('clips.hooks.writing', { n: phase.at + 1, total });
  if (phase.kind === 'sending') return t('clips.hooks.sending');
  if (failure) return t(failure.key, failure.params);
  if (hooks?.status === 'queued' || hooks?.status === 'running') return t('clips.hooks.burning');
  if (hooks?.status === 'failed') {
    const { word } = failureOf(hooks.error);
    return t('clips.hooks.failed', { why: word ? plainWords(t, word) : t('clips.why.unexpected') });
  }
  if (noWriter) return t('clips.hooks.noWriter');
  return hooks?.status === 'succeeded' ? t('clips.hooks.done') : '';
}

export function HookStories({ runId, stories, hooks, reload }: { runId: string; stories: readonly number[]; hooks: HooksView | null; reload: () => void }) {
  const t = useT();
  const source = useClipsSource().hooks;
  const mayManage = can(useRole(), 'workflows.manage');
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [failure, setFailure] = useState<Failure | null>(null);
  const [noWriter, setNoWriter] = useState(false);
  // a guard on state written after an `await` guards nothing: the press is held here (`pressGate`, ADR-122)
  const pressed = useRef(false);
  const burning = hooks?.status === 'queued' || hooks?.status === 'running';

  useEffect(() => {
    if (!burning) return undefined;
    const timer = setInterval(reload, BURN_POLL_MS);
    return () => clearInterval(timer);
  }, [burning, reload]);

  if (!source || !mayManage) return null;
  const busy = phase.kind !== 'idle' || burning;

  async function start(): Promise<void> {
    if (pressed.current || busy || !source) return;
    pressed.current = true;
    setFailure(null);
    try {
      const written = await writeHooks(stories, (n) => source.write(runId, n), sleep, (at) => setPhase({ kind: 'writing', at }));
      setNoWriter(!written.writer);
      setPhase({ kind: 'sending' });
      const started = await source.burn(runId, written.lines);
      if (isFailure(started)) setFailure(started);
    } catch {
      // the request never got an answer (the network, a deploy in between): nothing was started
      setFailure(fail('err.unexpected'));
    } finally {
      pressed.current = false;
      setPhase({ kind: 'idle' });
      reload();
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
      {/* always there, so a screen reader hears each change of where the hooks stand */}
      <p role="status" className="min-w-0 text-xs text-ink-600">
        {sayingOf(t, { phase, hooks, failure, noWriter, total: stories.length })}
      </p>
      {/* `aria-disabled`, not `disabled`: a button that disables itself under the finger drops focus to the page */}
      <Button size="sm" variant="paper" icon="wand" aria-disabled={busy || undefined} onClick={() => void start()}>
        {t(hooks?.shown ? 'clips.hooks.again' : 'clips.hooks.add')}
      </Button>
    </div>
  );
}

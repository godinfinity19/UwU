'use client';

import { useEffect, useRef, useState } from 'react';

import { fail, isFailure, type Failure } from '@/lib/action-result';
import type { MessageKey } from '@/lib/messages';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import type { Translator } from '@/lib/i18n';
import { useT } from '@/lib/prefs';
import { failureOf } from '@/lib/templates/content-repost/plain-words';
import { Button } from '@/components/ui/Button';

import type { HooksView } from './clips-actions';
import { plainWords } from './clips-model';
import { useClipsSource } from './clips-source';
import { writeHooks } from './hooks-model';

/**
 * ── A run's hook lines, from its gallery (ADR-141 #3, ADR-152) ───────────────
 *
 * "Add the hooks" above a run's gallery, clips or stories: the writer is asked for each one's line in turn
 * (`writeHooks`: a busy writer is waited on, then that one takes the plain line), the lines go to the burn on the
 * customer's server (`burnHooks`), and while the burn waits or works the gallery is read again every few seconds; once
 * it succeeds the route serves the burned files under the same names, and the cards play them. One line under the
 * button says where it stands, in the run's own noun. A person who may not start a run sees none of it.
 */

/** How often a burn at work is asked about while its gallery is open. */
const BURN_POLL_MS = 5_000;

/** What a run made, as its gallery names each one. */
export type HookNoun = 'story' | 'clip';

/** The lines that name what the run made, for each noun. */
const SAYINGS = {
  story: { writing: 'clips.hooks.writing', burning: 'clips.hooks.burning', done: 'clips.hooks.done', noWriter: 'clips.hooks.noWriter' },
  clip: { writing: 'clips.hooks.writing.clip', burning: 'clips.hooks.burning.clip', done: 'clips.hooks.done.clip', noWriter: 'clips.hooks.noWriter.clip' },
} as const satisfies Record<HookNoun, Record<'writing' | 'burning' | 'done' | 'noWriter', MessageKey>>;

type Phase = { readonly kind: 'idle' } | { readonly kind: 'writing'; readonly at: number } | { readonly kind: 'sending' };

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type Standing = { readonly phase: Phase; readonly hooks: HooksView | null; readonly failure: Failure | null; readonly noWriter: boolean; readonly total: number; readonly noun: HookNoun };

/** The one line that says where the hooks stand, or nothing before they were ever asked for. */
function sayingOf(t: Translator, { phase, hooks, failure, noWriter, total, noun }: Standing): string {
  const said = SAYINGS[noun];
  if (phase.kind === 'writing') return t(said.writing, { n: phase.at + 1, total });
  if (phase.kind === 'sending') return t('clips.hooks.sending');
  if (failure) return t(failure.key, failure.params);
  if (hooks?.status === 'queued' || hooks?.status === 'running') return t(said.burning);
  if (hooks?.status === 'failed') {
    const { word } = failureOf(hooks.error);
    return t('clips.hooks.failed', { why: word ? plainWords(t, word) : t('clips.why.unexpected') });
  }
  if (noWriter) return t(said.noWriter);
  return hooks?.status === 'succeeded' ? t(said.done) : '';
}

type HookLinesProps = { runId: string; noun: HookNoun; made: readonly number[]; hooks: HooksView | null; reload: () => void };

export function HookLines({ runId, noun, made, hooks, reload }: HookLinesProps) {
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
      const written = await writeHooks(made, (n) => source.write(runId, n), sleep, (at) => setPhase({ kind: 'writing', at }));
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
        {sayingOf(t, { phase, hooks, failure, noWriter, total: made.length, noun })}
      </p>
      {/* `aria-disabled`, not `disabled`: a button that disables itself under the finger drops focus to the page */}
      <Button size="sm" variant="paper" icon="wand" aria-disabled={busy || undefined} onClick={() => void start()}>
        {t(hooks?.shown ? 'clips.hooks.again' : 'clips.hooks.add')}
      </Button>
    </div>
  );
}

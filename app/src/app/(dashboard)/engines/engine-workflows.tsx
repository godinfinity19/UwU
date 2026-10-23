'use client';

import { useState, useTransition } from 'react';

import type { EngineWorkflowSummary } from '@/lib/engines/port';
import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import { clock, since } from '@/lib/format';
import { can } from '@/lib/org/types';
import { useRole } from '@/lib/org/role-context';
import { useLocale, useT } from '@/lib/prefs';
import { isolate } from '@/lib/text';
import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection } from '@/lib/workspace/types';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';

import {
  listEngineWorkflows,
  setEngineWorkflowActive,
  viewEngineWorkflow,
  type EngineWorkflowsAnswer,
  type EngineWorkflowViewAnswer,
} from './workflow-actions';
import { WorkflowViewer } from './workflow-viewer';

/** The workflow open in the viewer, and what the engine last said about it (`null` until the first answer). */
type Viewing = { readonly workflow: EngineWorkflowSummary; readonly answer: EngineWorkflowViewAnswer | null };

/**
 * The engine's own workflows, under the connection they live in — the broker's
 * control panel for automations the customer already has.
 *
 * Read on demand, not on page load: every look is a call to the customer's
 * engine with their key, so it happens when someone asks. Nothing is stored, so
 * the list says WHEN it was read rather than claiming to be current, and offers
 * to read again.
 *
 * Switching is the engine's job and it has effects outside this page in both
 * directions — a workflow switched off misses the orders that arrive meanwhile;
 * one switched on starts acting on its own — so each switch is confirmed, and
 * the list is re-read afterwards to show what the engine now says.
 *
 * Every member may open a workflow and see its steps (`WorkflowViewer`): the
 * customer sees what runs on their account, read-only, without opening the
 * engine itself.
 */
export function EngineWorkflows({ connection }: { connection: EngineConnection }) {
  const t = useT();
  const locale = useLocale();
  const mayToggle = can(useRole(), 'workflows.manage');
  const { toast, openOverlay } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState<EngineWorkflowsAnswer | null>(null);
  const [loading, startLoading] = useTransition();
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [reading, startReading] = useTransition();

  const load = () => startLoading(async () => setAnswer(await listEngineWorkflows(connection.id)));

  /** Opens the viewer on `w` (a fresh read keeps the last answer on screen) and reads it; an answer for a workflow no longer open is dropped. */
  const read = (w: EngineWorkflowSummary) => {
    setViewing((current) => (current?.workflow.id === w.id ? current : { workflow: w, answer: null }));
    startReading(async () => {
      const next = await viewEngineWorkflow(connection.id, w.id);
      setViewing((current) => (current?.workflow.id === w.id ? { workflow: w, answer: next } : current));
    });
  };

  const reveal = (next: boolean) => {
    setOpen(next);
    if (next && !answer) load();
  };

  const confirmSwitch = (w: EngineWorkflowSummary) => {
    const on = !w.active;
    openOverlay({
      kind: 'confirm',
      title: t(on ? 'wf.engine.confirmOn.title' : 'wf.engine.confirmOff.title'),
      body: t(on ? 'wf.engine.confirmOn.body' : 'wf.engine.confirmOff.body', { name: isolate(w.name) }),
      confirmLabel: t(on ? 'wf.engine.turnOn' : 'wf.engine.turnOff'),
      tone: 'neutral',
      onConfirm: async () => {
        const res = await setEngineWorkflowActive(connection.id, w.id, on);
        toast(res.ok ? 'ok' : 'bad', t(res.key, res.params));
        load();
      },
    });
  };

  const listId = `engine-workflows-${connection.id}`;

  return (
    <div className="flex flex-col gap-2">
      <Button size="sm" variant="ghost" icon="branch" aria-expanded={open} aria-controls={listId} className="self-start" onClick={() => reveal(!open)}>
        {open ? t('wf.engine.hide') : t('wf.engine.show')}
      </Button>

      {open ? (
        <section id={listId} aria-label={t('wf.engine.title')} aria-busy={loading} className="rounded-in border border-ink-150 bg-white/50 p-3">
          {answer === null ? (
            <p role="status" className="text-body text-ink-600">
              {t('wf.engine.loading')}
            </p>
          ) : !answer.ok ? (
            <div role="alert" className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 text-body text-critical-ink">{t(answer.key, answer.params)}</p>
              <Button size="sm" icon="refresh" disabled={loading} onClick={load}>
                {t('action.retry')}
              </Button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 flex-1 text-xs text-ink-500">{t('wf.engine.live', { time: clock(answer.readAt, locale) })}</p>
                <Button size="sm" variant="ghost" icon="refresh" disabled={loading} onClick={load}>
                  {loading ? t('wf.engine.loading') : t('wf.engine.reload')}
                </Button>
              </div>

              {answer.workflows.length === 0 ? (
                <p className="mt-2 text-body text-ink-600">{t('wf.engine.empty')}</p>
              ) : (
                <ul className="mt-1 flex flex-col">
                  {answer.workflows.map((w) => (
                    // The name wraps rather than truncates: a person finds their workflow by
                    // its name, and an ellipsis on an English name inside a right-to-left row
                    // cuts the beginning — the part they would recognise. The controls drop
                    // to their own line when the name needs the room.
                    <li key={w.id} className="rule-dotted flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
                      <span className="min-w-[min(100%,14rem)] flex-1 break-words text-body font-medium text-ink-900">
                        <bdi>{w.name}</bdi>
                      </span>
                      <div className="ms-auto flex flex-wrap items-center justify-end gap-2">
                        {w.updatedAt ? <span className="text-xs text-ink-500">{t('wf.engine.updated', { when: since(w.updatedAt, locale) })}</span> : null}
                        <StatusPill tone={w.active ? 'ok' : 'muted'} icon={false}>
                          {w.active ? t('wf.engine.on') : t('wf.engine.off')}
                        </StatusPill>
                        <Button size="sm" variant="ghost" icon="eye" disabled={reading && viewing?.workflow.id === w.id} onClick={() => read(w)}>
                          {t('wf.view.open')}
                          <span className="sr-only">
                            {' — '}
                            <bdi>{w.name}</bdi>
                          </span>
                        </Button>
                        {mayToggle ? (
                          <Button size="sm" variant="outline" disabled={loading} onClick={() => confirmSwitch(w)}>
                            {w.active ? t('wf.engine.turnOff') : t('wf.engine.turnOn')}
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {answer.workflows.length > 0 && !mayToggle ? (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-500">
                  <Icon name="lock" size={12} />
                  {t('wf.engine.readOnly')}
                </p>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      {viewing ? (
        <WorkflowViewer
          workflow={viewing.workflow}
          engineName={ENGINE_REGISTRY[connection.engine].name}
          answer={viewing.answer}
          busy={reading}
          onReload={() => read(viewing.workflow)}
          onClose={() => setViewing(null)}
        />
      ) : null}
    </div>
  );
}

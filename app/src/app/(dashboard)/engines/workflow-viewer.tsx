'use client';

import { outlineOf } from '@/lib/engines/outline';
import { MAX_GRAPH_STEPS } from '@/lib/engines/port';
import { clock } from '@/lib/format';
import { useLocale, useT } from '@/lib/prefs';
import { isolate } from '@/lib/text';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';

import { WorkflowMap } from './workflow-map';
import type { EngineWorkflowViewAnswer } from './workflow-actions';

/** The workflow a viewer opens: its engine id and name, and whether it is on when the list that opened it knows. */
export type ViewedWorkflow = { readonly id: string; readonly name: string; readonly active?: boolean };

/**
 * One of the engine's workflows, read-only: its steps and how they connect, as
 * the engine holds them now. The caller reads it (`viewEngineWorkflow`) and
 * passes the answer in, so this stays a picture of an answer — the design
 * preview draws it from a fixture.
 *
 * It says when it was read and that nothing is kept, offers to read again, and
 * says where a change is made: in the engine itself, which the person reaches
 * with their own account (ADR-075).
 */
export function WorkflowViewer({
  workflow,
  engineName,
  answer,
  busy,
  onReload,
  onClose,
}: {
  workflow: ViewedWorkflow;
  engineName: string;
  /** `null` while the first read is under way */
  answer: EngineWorkflowViewAnswer | null;
  /** a read is under way — the first, or a fresh one while the last answer stays on screen */
  busy: boolean;
  onReload: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const engine = isolate(engineName);
  const sub =
    workflow.active === undefined ? engine : t('wf.view.sub', { engine, state: workflow.active ? 'wf.engine.on' : 'wf.engine.off' });

  const footer = (
    <>
      <Button size="sm" variant="ghost" icon="refresh" disabled={busy} onClick={onReload}>
        {busy ? t('wf.engine.loading') : answer && !answer.ok ? t('action.retry') : t('wf.engine.reload')}
      </Button>
      <Button size="sm" onClick={onClose}>
        {t('action.close')}
      </Button>
    </>
  );

  return (
    <Modal open onClose={onClose} title={isolate(workflow.name)} sub={sub} width={640} footer={footer}>
      <div aria-busy={busy}>
        <ViewerBody answer={answer} engine={engine} />
      </div>
    </Modal>
  );
}

function ViewerBody({ answer, engine }: { answer: EngineWorkflowViewAnswer | null; engine: string }) {
  const t = useT();
  const locale = useLocale();

  if (answer === null) {
    return (
      <div className="flex flex-col gap-3">
        <p role="status" className="text-body text-ink-600">
          {t('wf.view.loading')}
        </p>
        {[0, 1, 2].map((row) => (
          <div key={row} aria-hidden="true" className="skeleton h-12" />
        ))}
      </div>
    );
  }

  if (!answer.ok) {
    return (
      <p role="alert" className="text-body text-critical-ink">
        {t(answer.key, answer.params)}
      </p>
    );
  }

  const { graph, readAt } = answer.value;
  const outline = outlineOf(graph);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-xs text-ink-600">{t('wf.engine.live', { time: clock(readAt, locale) })}</p>
        {outline.stepCount > 0 ? <p className="eyebrow">{t('wf.view.steps', { n: outline.stepCount })}</p> : null}
      </div>

      {graph.truncated ? (
        <p role="note" className="rounded-in border border-warning-line bg-warning-wash px-3 py-2 text-xs text-warning-ink">
          {t('wf.view.truncated', { max: MAX_GRAPH_STEPS, engine })}
        </p>
      ) : null}

      {outline.stepCount === 0 ? <p className="text-body text-ink-600">{t('wf.view.empty')}</p> : <WorkflowMap outline={outline} />}

      <p className="flex items-start gap-1.5 text-xs text-ink-600">
        <Icon name="lock" size={12} className="mt-0.5 shrink-0" />
        {t('wf.view.readOnly', { engine })}
      </p>
    </div>
  );
}

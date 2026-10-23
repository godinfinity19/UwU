'use client';

import { useState, useTransition, type ReactNode } from 'react';

import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import type { EngineConnection } from '@/lib/workspace/types';

import { viewEngineWorkflow, type EngineWorkflowViewAnswer } from './workflow-actions';
import { WorkflowViewer, type ViewedWorkflow } from './workflow-viewer';

type Viewing = {
  readonly connection: EngineConnection;
  readonly workflow: ViewedWorkflow;
  /** `null` until the engine's first answer */
  readonly answer: EngineWorkflowViewAnswer | null;
};

export type WorkflowViewerControls = {
  /** Opens the viewer on `workflow` and reads it; reading the open one again keeps its last answer on screen. */
  readonly open: (connection: EngineConnection, workflow: ViewedWorkflow) => void;
  /** a read of this workflow is under way */
  readonly isReading: (workflowId: string) => boolean;
  /** the dialog, for the caller to render — `null` while nothing is open */
  readonly dialog: ReactNode;
};

/**
 * The one way a list opens a workflow read-only (ADR-075) — a connection's
 * workflows and the run history both name workflows, and both open them here.
 * An answer that arrives for a workflow no longer open is dropped.
 */
export function useWorkflowViewer(): WorkflowViewerControls {
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [busy, startReading] = useTransition();

  const open = (connection: EngineConnection, workflow: ViewedWorkflow) => {
    const isThis = (current: Viewing | null) => current?.connection.id === connection.id && current.workflow.id === workflow.id;
    setViewing((current) => (isThis(current) ? current : { connection, workflow, answer: null }));
    startReading(async () => {
      const answer = await viewEngineWorkflow(connection.id, workflow.id);
      setViewing((current) => (isThis(current) ? { connection, workflow, answer } : current));
    });
  };

  const dialog = viewing ? (
    <WorkflowViewer
      workflow={viewing.workflow}
      engineName={ENGINE_REGISTRY[viewing.connection.engine].name}
      answer={viewing.answer}
      busy={busy}
      onReload={() => open(viewing.connection, viewing.workflow)}
      onClose={() => setViewing(null)}
    />
  ) : null;

  return { open, isReading: (workflowId) => busy && viewing?.workflow.id === workflowId, dialog };
}

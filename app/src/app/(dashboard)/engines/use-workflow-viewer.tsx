'use client';

import { useState, type ReactNode } from 'react';

import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import { lastAsked } from '@/lib/net/lanes';
import { useWork } from '@/lib/use-work';
import type { EngineConnection } from '@/lib/workspace/types';

import type { EngineWorkflowViewAnswer } from './workflow-actions';
import { WORKFLOW_READS } from './workflow-reads';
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
  /** the dialog, for the caller to render — `null` while nothing is open */
  readonly dialog: ReactNode;
};

/**
 * The one way a list opens a workflow read-only (ADR-075) — a connection's
 * workflows, the installed ones and the run history all name workflows, and
 * all open them here. An answer that arrives for a workflow no longer open, or
 * after a newer read of the same one was asked for, is dropped.
 *
 * The button that opens it stays enabled while the read runs: the dialog
 * covers it, and a button that disables itself loses focus — to `<body>` while
 * the dialog opens, and for good when the dialog is closed before the answer
 * (focus is handed back to a disabled button). A second click before the
 * dialog appears reads the same workflow again; the later ask's answer stands.
 */
export function useWorkflowViewer(): WorkflowViewerControls {
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [busy, startReading] = useWork();
  const [latest] = useState(lastAsked);

  const open = (connection: EngineConnection, workflow: ViewedWorkflow) => {
    const isThis = (current: Viewing | null) => current?.connection.id === connection.id && current.workflow.id === workflow.id;
    setViewing((current) => (isThis(current) ? current : { connection, workflow, answer: null }));
    startReading(async () => {
      const answer = await latest(() => WORKFLOW_READS.view(connection.id, workflow.id));
      if (answer) setViewing((current) => (isThis(current) ? { connection, workflow, answer } : current));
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

  return { open, dialog };
}

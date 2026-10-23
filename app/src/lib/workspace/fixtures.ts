import type { WorkspaceData } from '@/lib/workspace/types';

/**
 * Fixture workspaces for the design preview route and for tests. Realistic
 * shapes, invented content — never seeded into a database.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const CONN_SHOP = '22222222-2222-4222-8222-222222222222';
const CONN_CLOUD = '22222222-2222-4222-8222-222222222223';
const INSTALL = '33333333-3333-4333-8333-333333333333';

const at = (iso: string) => iso;

export const EMPTY_FIXTURE: WorkspaceData = {
  connections: [],
  installs: [],
  runs: [],
  servers: [],
  memberCount: 1,
};

export const ACTIVE_FIXTURE: WorkspaceData = {
  connections: [
    {
      id: CONN_SHOP,
      orgId: ORG,
      engine: 'n8n',
      label: 'Shop server',
      baseUrl: 'https://n8n.shop.example.com',
      status: 'connected',
      lastTestedAt: at('2026-10-23T07:40:00.000Z'),
      lastError: null,
      hasWebhookSecret: true,
      workflowCount: 7,
      createdAt: at('2026-10-20T10:00:00.000Z'),
      updatedAt: at('2026-10-23T07:40:00.000Z'),
    },
    {
      id: CONN_CLOUD,
      orgId: ORG,
      engine: 'n8n',
      label: 'Cloud account',
      baseUrl: 'https://acme.app.n8n.cloud',
      status: 'error',
      lastTestedAt: at('2026-10-23T06:05:00.000Z'),
      lastError: { kind: 'unauthorized' },
      hasWebhookSecret: true,
      workflowCount: 2,
      createdAt: at('2026-10-21T15:20:00.000Z'),
      updatedAt: at('2026-10-23T06:05:00.000Z'),
    },
  ],
  installs: [
    {
      id: INSTALL,
      orgId: ORG,
      connectionId: CONN_SHOP,
      templateId: 'order-confirmation',
      templateVersion: 1,
      engineWorkflowId: '41',
      status: 'active',
      lastError: null,
      installedAt: at('2026-10-21T09:00:00.000Z'),
      updatedAt: at('2026-10-21T09:00:00.000Z'),
    },
  ],
  runs: [
    run(1, '41', 'Order confirmation', 'succeeded', '2026-10-23T08:10:00.000Z', '2026-10-23T08:10:04.000Z', INSTALL),
    run(2, '41', 'Order confirmation', 'succeeded', '2026-10-23T07:52:00.000Z', '2026-10-23T07:52:03.000Z', INSTALL),
    run(3, '12', 'Daily stock report', 'failed', '2026-10-23T06:00:00.000Z', '2026-10-23T06:00:41.000Z', null, 'Google Sheets: 403 insufficient permissions'),
    run(4, '41', 'Order confirmation', 'running', '2026-10-23T08:14:00.000Z', null, INSTALL),
    run(5, '9', 'Lead capture (Typeform)', 'succeeded', '2026-10-22T19:30:00.000Z', '2026-10-22T19:30:02.000Z', null),
    run(6, '9', 'Lead capture (Typeform)', 'cancelled', '2026-10-22T18:02:00.000Z', '2026-10-22T18:02:30.000Z', null),
    run(7, '12', 'Daily stock report', 'succeeded', '2026-10-22T06:00:00.000Z', '2026-10-22T06:00:39.000Z', null),
    run(8, '41', 'Order confirmation', 'succeeded', '2026-10-22T15:45:00.000Z', '2026-10-22T15:45:05.000Z', INSTALL),
  ],
  servers: [
    {
      id: '66666666-6666-4666-8666-666666666666',
      orgId: ORG,
      provider: 'hetzner',
      region: 'fsn1',
      plan: 'cx22',
      status: 'provisioning',
      hostname: null,
      connectionId: null,
      requestedAt: at('2026-10-22T12:00:00.000Z'),
      readyAt: null,
      lastError: null,
    },
  ],
  memberCount: 3,
};

function run(
  n: number,
  workflowId: string,
  name: string,
  status: WorkspaceData['runs'][number]['status'],
  startedAt: string,
  finishedAt: string | null,
  installId: string | null,
  error: string | null = null,
): WorkspaceData['runs'][number] {
  return {
    id: `44444444-4444-4444-8444-${String(n).padStart(12, '0')}`,
    orgId: ORG,
    connectionId: CONN_SHOP,
    installId,
    engineRunId: String(1000 + n),
    engineWorkflowId: workflowId,
    workflowName: name,
    status,
    startedAt,
    finishedAt,
    error,
    syncedAt: at('2026-10-23T08:15:00.000Z'),
  };
}

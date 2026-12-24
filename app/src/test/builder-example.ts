import type { BuilderContext } from '@/lib/workflow-builder/check';
import type { Plan } from '@/lib/workflow-builder/plan';
import type { Fixtures } from '@/lib/workflow-builder/simulate';

/**
 * The one private example (`NewVisionRust/MASTER-PLAN.md` §9, journey 3): the daily report with an approval step added
 * before it is sent. Every identifier is synthetic, and nothing here is offered to a customer.
 */

const EXAMPLE_ORG = '00000000-0000-4000-8000-000000000001';

export const EXAMPLE_CONTEXT: BuilderContext = {
  org: EXAMPLE_ORG,
  ceilingUnits: 10,
  allowed: ['schedule.daily', 'rows.read', 'report.summarise', 'report.render', 'approval.request', 'email.send'],
  connections: [
    { id: 'conn-sheet', org: EXAMPLE_ORG, family: 'sheets' },
    { id: 'conn-mail', org: EXAMPLE_ORG, family: 'email' },
  ],
  destinations: [{ id: 'dest-ops', org: EXAMPLE_ORG, kind: 'email' }],
};

export const EXAMPLE_PLAN: Plan = {
  schema: 1,
  id: 'daily-operations-report',
  revision: 1,
  name: 'Daily operations report',
  steps: [
    { id: 'every-day', capability: 'schedule.daily', version: 1, settings: { timezone: 'Africa/Cairo', at: '08:00' } },
    { id: 'read', capability: 'rows.read', version: 1, settings: { maxRows: 50 }, connection: 'conn-sheet' },
    { id: 'summarise', capability: 'report.summarise', version: 1, settings: { fields: ['orders', 'returns'] } },
    { id: 'render', capability: 'report.render', version: 1, settings: { format: 'text' } },
    { id: 'approve', capability: 'approval.request', version: 1, settings: { approver: 'owner' } },
    {
      id: 'send',
      capability: 'email.send',
      version: 1,
      settings: { subject: 'Daily report' },
      connection: 'conn-mail',
      destination: 'dest-ops',
    },
  ],
  links: [
    { from: 'every-day', to: 'read', input: 'tick' },
    { from: 'read', to: 'summarise', input: 'rows' },
    { from: 'summarise', to: 'render', input: 'summary' },
    { from: 'render', to: 'approve', input: 'document' },
    { from: 'approve', to: 'send', input: 'document' },
  ],
};

export const EXAMPLE_FIXTURES: Fixtures = {
  rows: [
    { orders: 4, returns: 1 },
    { orders: 6, returns: 0 },
  ],
};

import type { Limit } from '@/lib/products/manifest';
import type { ProductSource, Step } from '@/lib/products/profiles/source';

/**
 * ── The daily report as a product source ────────────────────────────────────
 *
 * Its steps are the program's own (`installed.ts` runs them), written down so that a build decides who does each: the
 * company's side or the copy's own (`NewVisionRust/MASTER-PLAN.md` §7). What it reports and how is in neither's hands:
 * those steps are the core. It publishes to no platform, so it has no publisher in either build.
 */

/** The one function of the company it may ask, a line on what stands out in a day. The report never waits for it. */
export const REMARK = 'report.remark';

export type Party = 'company' | 'copy';

const step = (name: string, type: string, parameters: object = {}): Step => ({ name, type, parameters });
const to = (node: string) => ({ main: [[{ node, type: 'main', index: 0 }]] });
const limit = (feature: string): Limit => ({ feature, state: 'unavailable', why: 'company-side' });

const by = (party: Party) => ({
  wake: step('Wake for a day', 'report.wake', { by: party }),
  leave: step('Have leave to run', 'report.leave', { by: party }),
  deliver: step('Deliver', 'report.deliver', { by: party }),
  keep: step('Keep the receipt', 'report.keep', { by: party }),
});
const [company, copy] = [by('company'), by('copy')];

const WAKING = { 'Wake for a day': to('Have leave to run') };
const LEAVE = { 'Have leave to run': to('Compose') };
const DELIVERING = { Deliver: to('Keep the receipt') };

export const REPORT_SOURCE: ProductSource = {
  file: 'report.json',
  document: {
    name: 'Daily operations report',
    nodes: [
      company.wake,
      company.leave,
      step('Compose', 'report.compose'),
      step('Remark on a day', 'report.function', { id: REMARK, version: 1 }),
      company.deliver,
      company.keep,
      step('Take a new release', 'report.update'),
    ],
    connections: { ...WAKING, ...LEAVE, Compose: to('Deliver'), ...DELIVERING },
    settings: {},
  },
  points: {
    trigger: [company.wake.name],
    delivery: [company.deliver.name, company.keep.name],
    publisher: [],
    identity: [company.leave.name],
    updates: ['Take a new release'],
  },
  portable: {
    trigger: { nodes: [copy.wake], connections: WAKING, limits: [] },
    delivery: { nodes: [copy.deliver, copy.keep], connections: DELIVERING, limits: [] },
    publisher: 'none',
    identity: { nodes: [copy.leave], connections: LEAVE, limits: [limit('dashboard')] },
    updates: { nodes: [], connections: {}, limits: [limit('managed-updates')] },
  },
  allowance: {
    document: ['name', 'nodes', 'connections', 'settings'],
    settings: [],
    node: ['name', 'type', 'parameters'],
    types: {
      'report.wake': ['by'],
      'report.leave': ['by'],
      'report.compose': [],
      'report.function': ['id', 'version'],
      'report.deliver': ['by'],
      'report.keep': ['by'],
    },
    hosts: [],
  },
};

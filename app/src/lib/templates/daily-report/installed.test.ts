import { describe, expect, it } from 'vitest';

import type { OpenArtifact } from '@/lib/products/profiles/install';
import { memoryJournal, testDestination } from '@/test/report-doubles';
import { ORG_A, REPORT_DOCUMENT, sealed } from '@/test/releases';

import { askFunction, copySide, wakeReport, type Side } from './installed';
import { REPORT_SOURCE } from './release-source';

/** What the report's program does with a package or a side that is not what it should be. */

const NOW = Date.parse('2026-12-24T12:00:00Z');
const SETTINGS = { v: 1, timeZone: 'UTC', at: '08:00', fields: ['orders'], locale: 'en', destination: { kind: 'test', address: 'desk' } };

const release = await sealed(REPORT_DOCUMENT);
const other = await sealed({ ...REPORT_DOCUMENT, version: 2 });
const artifact = (document: unknown = REPORT_SOURCE.document): OpenArtifact => ({ release, profile: 'managed', pack: { files: { [REPORT_SOURCE.file]: document } } });

function company(members: Partial<Side> = {}) {
  const destination = testDestination();
  const leave = async () => ({ org: ORG_A, release, through: ['g-1'] });
  return { destination, side: { dayDue: async () => '2026-12-23', leave, journal: memoryJournal(), destination, ...members } satisfies Side };
}
const wake = (installed: OpenArtifact, side: Side) =>
  wakeReport({ artifact: installed, install: 'i-1', settings: SETTINGS, rows: [] }, { company: side, copy: side }, () => NOW);

describe('waking an installed report', () => {
  it('sends nothing on leave that was given for another release', async () => {
    const { side, destination } = company({ leave: async () => ({ org: ORG_A, release: other, through: ['g-1'] }) });
    expect(await wake(artifact(), side)).toEqual({ kind: 'no-leave' });
    expect(destination.taken).toEqual([]);
  });

  it('runs no document but a whole report: a step missing, one twice or one it does not know', async () => {
    const { nodes } = REPORT_SOURCE.document;
    const deliver = nodes.filter(({ type }) => type === 'report.deliver');
    const documents = [
      null,
      { nodes: [] },
      { nodes: nodes.filter(({ type }) => type !== 'report.leave') },
      { nodes: [...nodes, ...deliver] },
      { nodes: [...nodes, { name: 'More', type: 'report.shell', parameters: {} }] },
    ];
    for (const document of documents) expect(await wake(artifact(document), company().side), JSON.stringify(document)).toEqual({ kind: 'not-a-report' });
    expect(await wake(artifact(), company().side)).toMatchObject({ kind: 'delivered' });
  });

  it('gives a copy’s pass to no build but the portable one', async () => {
    const side = copySide({ artifact: artifact(), owner: ORG_A, schedule: SETTINGS, since: 0, clock: () => NOW, journal: memoryJournal(), destination: testDestination() });
    expect(await side.leave()).toBeNull();
  });
});

describe('asking for a function', () => {
  it('asks for none the product does not name, and passes on why one was refused', async () => {
    const refuses = async () => ({ ok: false, why: 'no-right' }) as const;
    const ask = (fn: string) => askFunction(artifact(), { fn, requestId: 'remark-01', input: {} }, refuses);
    expect(await ask('media.analyze')).toEqual({ kind: 'refused', why: 'not-this-products' });
    expect(await ask('report.remark')).toEqual({ kind: 'refused', why: 'no-right' });
  });
});

import { beforeAll, describe, expect, it } from 'vitest';

import type { Install } from '@/lib/entitlements/admission';
import { foldGrants, type GrantEvent } from '@/lib/entitlements/grants';
import { ORG_A, ORG_B, PRIVATE_REPORT_DOCUMENT, REPORT_DOCUMENT, SHORTS_DOCUMENT, sealed } from '@/test/releases';

import { passFor, passOfCopy, releasesSeenBy } from './access';
import type { Release } from './release';

/**
 * Who sees a release and who may run it (`NewVisionRust/MASTER-PLAN.md` §9, third journey: "Tenant B cannot list or
 * execute it"; R07): the release's edition says who it exists for, and a grant says who may use its product. Neither
 * stands in for the other.
 */

const NOW = Date.parse('2026-12-24T10:00:00Z');

type Granted = Extract<GrantEvent, { kind: 'granted' }>;

function granted(org: string, grant: string, products: Granted['products'], allowance: Granted['allowance'] = null): Granted {
  return { kind: 'granted', key: `evt-${grant}`, org, grant, products, allowance, source: 'test', endsAt: null };
}

let shorts: Release;
let report: Release;
let privateReport: Release;
let releases: readonly Release[];

beforeAll(async () => {
  [shorts, report, privateReport] = await Promise.all([sealed(SHORTS_DOCUMENT), sealed(REPORT_DOCUMENT), sealed(PRIVATE_REPORT_DOCUMENT)]);
  releases = [shorts, report, privateReport];
});

describe('the releases an organisation sees', () => {
  it('are the public ones and its own private ones, and never another organisation’s', () => {
    expect(releasesSeenBy(releases, ORG_A)).toEqual([shorts, report, privateReport]);
    expect(releasesSeenBy(releases, ORG_B)).toEqual([shorts, report]);
  });
});

describe('the pass to run a release', () => {
  const both = foldGrants([granted(ORG_A, 'g-a', ['daily-report']), granted(ORG_B, 'g-b', ['daily-report'])]);
  const asked = (org: string, release: string, ledger = both, installed: readonly Install[] = []) =>
    passFor({ releases, ledger, org, now: NOW, installed, release });

  it('opens a private release to its own organisation, and a public one to both', () => {
    expect(asked(ORG_A, privateReport.digest)).toEqual({ ok: true, pass: { org: ORG_A, release: privateReport, through: ['g-a'] } });
    expect(asked(ORG_B, report.digest)).toEqual({ ok: true, pass: { org: ORG_B, release: report, through: ['g-b'] } });
  });

  it('answers another organisation’s private release as one that does not exist, whatever it was granted', () => {
    expect(asked(ORG_B, privateReport.digest)).toEqual({ ok: false, why: 'unknown' });
    expect(asked(ORG_B, privateReport.digest)).toEqual(asked(ORG_B, '0'.repeat(64)));
  });

  it('is not given by seeing a release: the product needs a grant in force', () => {
    expect(asked(ORG_A, shorts.digest)).toEqual({ ok: false, why: 'no-right' });
    const revoked = foldGrants([
      granted(ORG_A, 'g-a', ['daily-report']),
      { kind: 'revoked', key: 'evt-refund', org: ORG_A, grant: 'g-a', reason: 'refund' },
    ]);
    expect(asked(ORG_A, privateReport.digest, revoked)).toEqual({ ok: false, why: 'no-right' });
  });

  it('is given through the package an install of the product runs under, and not by a package alone', () => {
    const packaged = foldGrants([granted(ORG_A, 'g-plan', [], { ceiling: 'medium', units: 3 })]);
    const install: Install = { id: 'i-1', product: 'daily-report', drawsOn: 'g-plan', tier: 'medium', units: 3, at: NOW };
    expect(asked(ORG_A, report.digest, packaged)).toEqual({ ok: false, why: 'no-right' });
    expect(asked(ORG_A, report.digest, packaged, [install])).toMatchObject({ ok: true, pass: { through: ['g-plan'] } });
    expect(asked(ORG_A, shorts.digest, packaged, [install])).toEqual({ ok: false, why: 'no-right' });
    const smaller = foldGrants([granted(ORG_A, 'g-plan', [], { ceiling: 'basic', units: 3 })]);
    expect(asked(ORG_A, report.digest, smaller, [install])).toEqual({ ok: false, why: 'no-right' });
  });
});

describe('the pass of a copy that was handed over', () => {
  it('is its owner’s without anybody being asked, and is held through no grant', () => {
    expect(passOfCopy({ release: report, profile: 'portable' }, ORG_B)).toEqual({ org: ORG_B, release: report, through: [] });
  });

  it('is not given for the company’s own build, nor to one a private edition does not exist for', () => {
    expect(passOfCopy({ release: report, profile: 'managed' }, ORG_B)).toBeNull();
    expect(passOfCopy({ release: privateReport, profile: 'portable' }, ORG_A)).not.toBeNull();
    expect(passOfCopy({ release: privateReport, profile: 'portable' }, ORG_B)).toBeNull();
  });
});

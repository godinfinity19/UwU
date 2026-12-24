import 'server-only';

import { z } from 'zod';

import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { IDEMPOTENT } from '@/lib/supabase/fetch';
import { ABSENT_CODES } from '@/lib/supabase/sqlstate';
import { decidedTiers, TEMPLATE_ORDER, type TemplateId } from '@/lib/templates/catalog';
import type { ProductInstallRow, ProductInstallVerdict, ProductUninstallVerdict } from '@/types/db';

import { admit, type Admission, type Install, type Refusal } from './admission';
import type { Ledger } from './grants';
import { ledgerOf } from './store';
import { TIER_ORDER } from './tiers';

/**
 * What an organisation has installed under its grants, read and written on the server (W-222 (e), migration 0053).
 * Admission is pure and decides from the installs it is handed, so an install is written against the version of the
 * installs it was decided from: when they moved, the door refuses, and it is decided again from what is there now. Who
 * may install or remove is the caller's to decide, and so is what the engine does with the answer.
 */

/** The most installs one organisation's rights are counted over. Its read asks one more, under PostgREST's cap of 1,000. */
export const MOST_INSTALLS = 500;
/** Two people pressing at once settle on the second try. An organisation whose installs move three times is told to press again. */
const TRIES = 3;

const COLUMNS = 'id, product, grant_id, tier, units, installed_at';
const rowSchema = z
  .object({
    id: z.uuid(),
    product: z.enum(TEMPLATE_ORDER),
    grant_id: z.string().min(1),
    tier: z.enum(TIER_ORDER).nullable(),
    units: z.number().int().nonnegative(),
    installed_at: z.iso.datetime({ offset: true }),
  })
  .transform(({ grant_id, installed_at, ...row }): Install => ({ ...row, drawsOn: grant_id, at: Date.parse(installed_at) }));
type StoredInstall = Pick<ProductInstallRow, 'id' | 'product' | 'grant_id' | 'tier' | 'units' | 'installed_at'>;

const installVerdict = z.enum(['installed', 'stale', 'ungranted', 'taken']) satisfies z.ZodType<ProductInstallVerdict>;
const uninstallVerdict = z.enum(['removed', 'missing']) satisfies z.ZodType<ProductUninstallVerdict>;

export type InstallsRead =
  /** `version` is what the installs were at when they were counted, and what a decision made from them is written against */
  | { readonly ok: true; readonly installed: readonly Install[]; readonly version: number }
  /** as a `LedgerRead`'s: `absent` is a database without the record (0053) */
  | { readonly ok: false; readonly why: 'absent' | 'unread' | 'too-many' | 'malformed' };

/** One press: `id` is made for it by whoever asks, and is the install's own, so the press can be sent again. */
export type InstallRequest = { readonly org: string; readonly product: TemplateId; readonly id: string; readonly now?: number };

export type Installation =
  | { readonly kind: 'installed' }
  /** `taken`: the press's id names another install, or one since removed */
  | { readonly kind: 'refused'; readonly why: Refusal | 'taken' }
  /** the organisation's installs moved under every try, and nothing was written */
  | { readonly kind: 'busy' }
  /** the record could not be read or did not answer: the same press may be sent again */
  | { readonly kind: 'unwritten' };

function unreadable(org: string, code: string): InstallsRead {
  console.warn(`[entitlements] the installs of ${org} could not be read: ${code}`);
  return { ok: false, why: ABSENT_CODES.has(code) ? 'absent' : 'unread' };
}

function uncountable(org: string, why: 'too-many' | 'malformed', detail: string): InstallsRead {
  reportServerTrouble('entitlements.installs', `[entitlements] the installs of ${org} cannot be counted: ${detail}`, 'error', { why });
  return { ok: false, why };
}

function installsIn(org: string, rows: readonly StoredInstall[], version: number): InstallsRead {
  if (rows.length > MOST_INSTALLS) return uncountable(org, 'too-many', `more than ${MOST_INSTALLS}`);
  const installed: Install[] = [];
  for (const row of rows) {
    const parsed = rowSchema.safeParse(row);
    if (!parsed.success) return uncountable(org, 'malformed', `the install ${row.id} does not parse`);
    installed.push(parsed.data);
  }
  return { ok: true, installed, version };
}

/**
 * What one organisation has installed now. The version is read before the rows: a write that lands between the two
 * leaves the version behind, and a decision made from them is refused rather than let through. A row that does not
 * parse fails the whole read, since one left out would free the units it holds.
 */
export async function installsOf(org: string): Promise<InstallsRead> {
  const admin = createSupabaseAdminClient();
  const last = await admin.from('product_installs').select('revision').eq('org_id', org).order('revision', { ascending: false }).limit(1);
  if (last.error !== null) return unreadable(org, last.error.code);
  const { data, error } = await admin
    .from('product_installs')
    .select(COLUMNS)
    .eq('org_id', org)
    .is('removed_at', null)
    .order('revision')
    .limit(MOST_INSTALLS + 1);
  if (error !== null) return unreadable(org, error.code);
  return installsIn(org, data, last.data[0]?.revision ?? 0);
}

type Admitted = Extract<Admission, { admitted: true }>;

/** The door's word, or `null` when none came that can be acted on, which is told with the organisation's id. */
async function writeInstall({ org, product, id }: InstallRequest, { drawsOn, tier, units }: Admitted, version: number) {
  const { data, error } = await createSupabaseAdminClient()
    .rpc('product_install', {
      p_install: id,
      p_org: org,
      p_seen: version,
      p_product: product,
      p_grant: drawsOn,
      p_tier: tier,
      p_units: units,
    })
    .setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  const heard = installVerdict.safeParse(data);
  // the fold just read that grant from the same record the door looks in
  if (error === null && heard.success && heard.data !== 'ungranted') return heard.data;
  const why = error?.message ?? (heard.success ? `no grant ${drawsOn} is recorded` : 'its answer is not one we know');
  reportServerTrouble('entitlements.installs', `[entitlements] ${product} could not be installed for ${org}: ${why}`, 'error', { step: 'install' });
  return null;
}

/** One decision, from the installs as they are now; `stale` when they moved before it was written. */
async function decideOnce(request: InstallRequest, ledger: Ledger, now: number): Promise<Installation | 'stale'> {
  const read = await installsOf(request.org);
  if (!read.ok) return { kind: 'unwritten' };
  if (read.installed.some((install) => install.id === request.id && install.product === request.product)) return { kind: 'installed' };
  const { org, product } = request;
  const admission = admit({ ledger, org, now, installed: read.installed, product, tiers: decidedTiers() });
  if (!admission.admitted) return { kind: 'refused', why: admission.why };
  const verdict = await writeInstall(request, admission, read.version);
  if (verdict === null) return { kind: 'unwritten' };
  if (verdict === 'taken') return { kind: 'refused', why: 'taken' };
  return verdict === 'stale' ? 'stale' : { kind: 'installed' };
}

/**
 * Installs one workflow under the grant that admits it, or says why none does. The rights are read once: a grant given
 * or ended while this decides is the next press's, and `standings` answers whether what was installed runs.
 */
export async function installProduct(request: InstallRequest): Promise<Installation> {
  const rights = await ledgerOf(request.org);
  if (!rights.ok) return { kind: 'unwritten' };
  const now = request.now ?? Date.now();
  for (let tried = 0; tried < TRIES; tried += 1) {
    const outcome = await decideOnce(request, rights.ledger, now);
    if (outcome !== 'stale') return outcome;
  }
  console.warn(`[entitlements] ${request.product} was not installed for ${request.org}: its installs moved ${TRIES} times`);
  return { kind: 'busy' };
}

/** Removes an install, which gives its units back and keeps its record; asked again, it answers the same. */
export async function uninstallProduct({ org, id }: { readonly org: string; readonly id: string }): Promise<ProductUninstallVerdict | 'unwritten'> {
  const { data, error } = await createSupabaseAdminClient()
    .rpc('product_uninstall', { p_org: org, p_install: id })
    .setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  const heard = uninstallVerdict.safeParse(data);
  if (error === null && heard.success) return heard.data;
  const why = error?.message ?? 'its answer is not one we know';
  reportServerTrouble('entitlements.installs', `[entitlements] the install ${id} of ${org} could not be removed: ${why}`, 'error', { step: 'remove' });
  return 'unwritten';
}

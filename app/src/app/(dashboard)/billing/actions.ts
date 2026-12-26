'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { fail, isFailure, succeed, type ActionResult } from '@/lib/action-result';
import { uninstallProduct } from '@/lib/entitlements/installs';

import { session } from '@/lib/org/session';

const installId = z.guid();

/**
 * Removes one workflow from what the organization holds, which is how a customer chooses what stays under a smaller
 * package (W-222 (h)). It changes the record of rights alone: nothing is installed under a grant from a page yet, and
 * the path that will install one on an engine is the one that takes it off there.
 */
export async function removeHeldWorkflow(id: unknown): Promise<ActionResult> {
  const install = installId.safeParse(id);
  if (!install.success) return fail('err.invalid');
  const caller = await session('billing.manage');
  if (isFailure(caller)) return caller;
  const outcome = await uninstallProduct({ org: caller.orgId, id: install.data });
  if (outcome === 'unwritten') return fail('err.unexpected');
  if (outcome === 'missing') return fail('err.notFound');
  revalidatePath('/billing');
  return succeed('bill.rights.removed');
}

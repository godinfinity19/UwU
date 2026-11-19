import 'server-only';

import { readFailed, type Failure } from '@/lib/action-result';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/** How many of the workspace's latest publications the suggestions are read from. */
const RECENT = 200;

/**
 * The texts this workspace published lately, newest first: each publication's caption and the words its platform's
 * options carried (a title, a description), never a token or a picture. Read with the service role, as every
 * publication is (migration `0020`), and always within the one organisation.
 */
export async function publishedTexts(orgId: string): Promise<readonly string[] | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('publications')
    .select('caption, options')
    .eq('org_id', orgId)
    .order('created_at', { ascending: false })
    .limit(RECENT);
  if (error) return readFailed('publishing', 'publications', error);
  return ((data ?? []) as { caption: string | null; options: unknown }[]).flatMap((row) => [row.caption ?? '', ...wordsIn(row.options)]);
}

/** Every string an options object holds, at any depth: the words a platform was sent. */
function wordsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(wordsIn);
  if (value && typeof value === 'object') return Object.values(value).flatMap(wordsIn);
  return [];
}

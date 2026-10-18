import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getActiveOrg } from '@/lib/org/active'
import { PageHeader } from '@/components/shell/PageHeader'
import { SettingsForm } from './settings-form'
import { KeyRotationCard } from './key-rotation'

export const dynamic = 'force-dynamic'

/**
 * Settings — the server half.
 *
 * The RAW `settings` row is read here rather than taken from the studio snapshot
 * on purpose. `mapSettings()` clamps `daily_post_limit` with `Math.max(1, …)`,
 * and in `evaluatePublishGuard()` a stored **0 means «no daily limit»** — so a
 * form seeded from the derived view would show `1` to an owner who had chosen
 * "unlimited", and saving that screen would silently write a hard limit of one
 * post a day. The form has to round-trip exactly what the column holds.
 */
export default async function SettingsPage(): Promise<JSX.Element> {
  const supabase = createSupabaseServerClient()
  const { data: settings } = await supabase.from('settings').select('*').maybeSingle()

  /* Rotation rewrites secrets for the whole installation, so the card is not
     rendered at all for anyone but the owner — and the action refuses again on
     its own, because hiding a Server Action's button hides nothing. */
  const { role } = await getActiveOrg(supabase)

  return (
    <>
      <PageHeader
        title="Settings"
        lede="What is enforced today, and what is saved for future wiring — both documented clearly here."
      />
      <SettingsForm settings={settings} />
      {role === 'owner' && <KeyRotationCard />}
    </>
  )
}

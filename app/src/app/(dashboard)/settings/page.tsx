import { createSupabaseServerClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/shell/PageHeader'
import { SettingsForm } from './settings-form'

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

  return (
    <>
      <PageHeader
        title="الإعدادات"
        lede="اللي شغّال، واللي بيتحفظ ولسه محدش بيقراه — الاتنين مكتوبين هنا."
      />
      <SettingsForm settings={settings} />
    </>
  )
}

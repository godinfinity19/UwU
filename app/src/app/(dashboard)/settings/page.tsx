import { createSupabaseServerClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui'
import { SettingsForm } from './settings-form'

export const dynamic = 'force-dynamic'

export default async function SettingsPage() {
  const supabase = createSupabaseServerClient()
  const { data: settings } = await supabase.from('settings').select('*').maybeSingle()

  return (
    <div>
      <PageHeader
        title="الإعدادات"
        description="اضبط مستوى الأتمتة، المنصات، مزوّدي الذكاء الاصطناعي، وحواجز الأمان."
      />
      <SettingsForm settings={settings} />
    </div>
  )
}

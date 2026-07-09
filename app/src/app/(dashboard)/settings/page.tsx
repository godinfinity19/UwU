import { createSupabaseServerClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui'
import { FadeIn } from '@/components/motion/primitives'
import { SettingsForm } from './settings-form'
import { N8nConnectionForm } from './n8n-form'

export const dynamic = 'force-dynamic'

export default async function SettingsPage() {
  const supabase = createSupabaseServerClient()
  const [{ data: settings }, { data: n8n }] = await Promise.all([
    supabase.from('settings').select('*').maybeSingle(),
    supabase.from('n8n_connections').select('*').maybeSingle(),
  ])

  return (
    <div>
      <FadeIn>
        <PageHeader
          title="الإعدادات"
          description="اضبط مستوى الأتمتة، المنصات، مزوّدي الذكاء الاصطناعي، وحواجز الأمان."
        />
      </FadeIn>

      <div className="space-y-4">
        <FadeIn delay={0.05}>
          <N8nConnectionForm connection={n8n} />
        </FadeIn>
        <SettingsForm settings={settings} />
      </div>
    </div>
  )
}

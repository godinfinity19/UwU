import { createSupabaseServerClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui'
import { FadeIn } from '@/components/motion/primitives'
import { GlowBackdrop } from '@/components/decor'
import { SettingsForm } from './settings-form'

export const dynamic = 'force-dynamic'

export default async function SettingsPage() {
  const supabase = createSupabaseServerClient()
  const { data: settings } = await supabase.from('settings').select('*').maybeSingle()

  return (
    <div className="relative">
      <GlowBackdrop tone="brand" />
      <div className="relative">
        <FadeIn>
          <PageHeader
            title="الإعدادات"
            description="اضبط مستوى الأتمتة، المنصات، مزوّدي الذكاء الاصطناعي، وحواجز الأمان."
          />
        </FadeIn>
        <SettingsForm settings={settings} />
      </div>
    </div>
  )
}

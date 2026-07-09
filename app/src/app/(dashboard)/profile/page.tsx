import { createSupabaseServerClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui'
import { ProfileForm } from './profile-form'

export const dynamic = 'force-dynamic'

export default async function ProfilePage() {
  const supabase = createSupabaseServerClient()
  const { data: profile } = await supabase.from('content_profile').select('*').maybeSingle()

  return (
    <div>
      <PageHeader
        title="ملف المحتوى"
        description="المعلومات دي بيقرأها المساعد الذكي كسياق — كل ما تكون أدق، كانت نتائجه أحسن."
      />
      <ProfileForm profile={profile} />
    </div>
  )
}

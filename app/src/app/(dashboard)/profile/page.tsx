import { createSupabaseServerClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/shell/PageHeader'
import { ProfileForm } from './profile-form'

export const dynamic = 'force-dynamic'

/**
 * The content profile — the server half.
 *
 * The RAW `content_profile` row is read here rather than taken from the studio
 * snapshot, because `mapProfile()` is deliberately lossy on three columns:
 * `posting_frequency` (free text → the first integer it contains),
 * `languages` (a comma string → an array), and `device` (an enum → a plain
 * string). Seeding the form from the derived view and saving it back would
 * rewrite «٣ مقاطع يوميًا» as «3» the first time the owner touched any other
 * field. The form round-trips the columns themselves.
 */
export default async function ProfilePage(): Promise<JSX.Element> {
  const supabase = createSupabaseServerClient()
  const { data: profile } = await supabase.from('content_profile').select('*').maybeSingle()

  return (
    <>
      <PageHeader
        title="ملف المحتوى"
        lede="السياق اللي المفروض الذكاء الاصطناعي يقراه قبل أي حاجة. كل ما يبقى أدق، النتايج تبقى أحسن."
      />
      <ProfileForm profile={profile} />
    </>
  )
}

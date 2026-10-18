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
 * rewrite "3 clips per day" as "3" the first time the owner touched any other
 * field. The form round-trips the columns themselves.
 */
export default async function ProfilePage(): Promise<JSX.Element> {
  const supabase = createSupabaseServerClient()
  const { data: profile } = await supabase.from('content_profile').select('*').maybeSingle()

  return (
    <>
      <PageHeader
        title="Content Profile"
        lede="The context the AI is meant to read before anything else. The more specific it is, the sharper the output."
      />
      <ProfileForm profile={profile} />
    </>
  )
}

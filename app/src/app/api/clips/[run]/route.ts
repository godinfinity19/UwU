import { readClips } from '@/app/(dashboard)/workflows/clips-actions'

/**
 * Where one content-repost run is and what it made, for a member of the run's organisation: what `readClips`
 * answers (its view, or why it could not say), as JSON that no cache keeps. A page follows its runs here and never
 * through a server action (ADR-169): Next sends a page's server actions one at a time and none can be given up, so a
 * read that hung held every action of the page, the publish included, and its run's card stood still for three hours
 * (ISSUES `BUG-58`). A fetch here carries its own time limit, and several can be asked side by side.
 *
 * Like the action it answers for, a read keeps what the engine said of the run when the person's role may keep it
 * (`keepRunView`): a sync, not a change anyone asked for, so a `GET` may do it.
 */
export const dynamic = 'force-dynamic'

const NO_STORE = 'private, no-store'

export async function GET(_request: Request, { params }: { params: Promise<{ run: string }> }): Promise<Response> {
  const { run } = await params
  return Response.json(await readClips(run), { headers: { 'Cache-Control': NO_STORE } })
}

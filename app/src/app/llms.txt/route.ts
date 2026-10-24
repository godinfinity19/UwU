import { llmsText } from '@/app/_site/llms'

/** `/llms.txt` — the site summarised for AI crawlers, from the site's own sentences (`app/_site/llms.ts`). */
export function GET(): Response {
  return new Response(llmsText(), { headers: { 'content-type': 'text/plain; charset=utf-8' } })
}

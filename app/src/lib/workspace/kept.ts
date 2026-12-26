/**
 * The summary as a cache holds it (`lib/status-cache`): what the page is sent, nothing of the database's own rows.
 * So it holds what that role is shown (engine addresses and names, workflows, runs and what they were asked,
 * servers), never a sealed key. What comes back is checked against the product's own shapes and its organization
 * before it is believed.
 */
import 'server-only'

import { z } from 'zod'

import type { Codec } from '@/lib/status-cache/cache'

import { workspaceDataSchema } from './types'

const collectionsSchema = workspaceDataSchema.omit({ memberCount: true })
const summarySchema = z.object({
  data: collectionsSchema,
  dropped: z.number().int().nonnegative(),
  /* when the rows were read: what a page says of their age is measured from it, however long they were kept */
  readAt: z.string().datetime(),
})

export type Summary = z.infer<typeof summarySchema>

/** What a read found, and whether all of it may stand for the organization's. */
export type SummaryRead<Rest> = Summary & Rest & { readonly isWhole: boolean }

export function summaryCodec<Rest extends object>(orgId: string, whole: Rest): Codec<SummaryRead<Rest>> {
  return {
    encode: ({ data, dropped, readAt, isWhole }) => (isWhole ? JSON.stringify({ data, dropped, readAt }) : null),
    decode(text) {
      let value: unknown
      try {
        value = JSON.parse(text)
      } catch {
        return null
      }
      const parsed = summarySchema.safeParse(value)
      if (!parsed.success) return null
      const rows = Object.values(parsed.data.data).flat()
      return rows.every((row) => row.orgId === orgId) ? { ...parsed.data, ...whole, isWhole: true } : null
    },
  }
}

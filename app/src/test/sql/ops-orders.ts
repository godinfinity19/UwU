import type { PGlite } from '@electric-sql/pglite'

/** The terms of an order: what the product asks for, and the most it may cost a month (0061, ADR-249). */
export type Terms = { provider: string; product: string; region: string; monthlyCents: number; payment: string }

export const TERMS: Terms = { provider: 'contabo', product: 'V153', region: 'EU', monthlyCents: 600, payment: 'payment-1' }

export type Limits = {
  servers: number
  monthlyCents: number
  ordersADay: number
  ordersADayEach: number
  endsADay: number
  endsADayEach: number
  wipesADay: number
}

/** Limits nothing in a test of another subject reaches. */
const WIDE: Limits = {
  servers: 1000,
  monthlyCents: 10_000_000,
  ordersADay: 1000,
  ordersADayEach: 1000,
  endsADay: 1000,
  endsADayEach: 1000,
  wipesADay: 1000,
}

/** Writes the one row of limits, as its owner does by hand. */
export async function setLimits(db: PGlite, limits: Partial<Limits> = {}): Promise<void> {
  const l = { ...WIDE, ...limits }
  await db.query(
    `insert into public.ops_limits (servers, monthly_cents, orders_a_day, orders_a_day_each, ends_a_day, ends_a_day_each, wipes_a_day)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (only_row) do update set servers = excluded.servers, monthly_cents = excluded.monthly_cents,
       orders_a_day = excluded.orders_a_day, orders_a_day_each = excluded.orders_a_day_each,
       ends_a_day = excluded.ends_a_day, ends_a_day_each = excluded.ends_a_day_each, wipes_a_day = excluded.wipes_a_day`,
    [l.servers, l.monthlyCents, l.ordersADay, l.ordersADayEach, l.endsADay, l.endsADayEach, l.wipesADay],
  )
}

/** Writes, under the server's present generation, that the product wants it running on `terms`, as the owner does. */
export async function wantServer(db: PGlite, server: string, terms: Partial<Terms> = {}): Promise<void> {
  const t = { ...TERMS, ...terms }
  await wish(db, server, `'running', $2, $3, $4, $5, $6`, [t.provider, t.product, t.region, t.monthlyCents, t.payment])
}

/** Writes that the product wants the server's contract ended; `thoughHanded`, though its customer holds it. */
export async function wantEnd(db: PGlite, server: string, { thoughHanded = false } = {}): Promise<void> {
  await wish(db, server, `'ended', p_though_handed => $2`, [thoughHanded])
}

async function wish(db: PGlite, server: string, words: string, values: unknown[]): Promise<void> {
  const { rows } = await db.query<{ verdict: string }>(
    `select public.ops_desire(a.server_id, a.org_id, a.generation, ${words}) as verdict from public.ops_allocations a where a.server_id = $1`,
    [server, ...values],
  )
  if (rows[0]?.verdict !== 'written') throw new Error(`the wish for ${server} was not written: ${rows[0]?.verdict ?? 'no such server'}`)
}

/** The role of the one program that holds a hosting provider's key (0061, ADR-249). */
export async function asProvider<T>(db: PGlite, fn: () => Promise<T>): Promise<T> {
  await db.exec('set role uwu_provider')
  try {
    return await fn()
  } finally {
    await db.exec('reset role')
  }
}

/** A command Rust Ops reserved, as `ops_reserve` answers it. */
type Reserved = { intent_id: number | null; claim_version: number | null }
export type Outcome = 'accepted' | 'refused' | 'unknown' | 'turned_down'

/**
 * What the provider said to a command, and Rust Ops' word of it in the journal, as `uwu_ops`: whether the word was
 * written. An accepted command is under a reference of its own unless the test names one.
 */
export async function settleAs(db: PGlite, { intent_id, claim_version }: Reserved, outcome: Outcome, reference = `order-${intent_id}`): Promise<boolean> {
  if (intent_id === null) throw new Error('the command was not reserved')
  const answered = outcome === 'accepted' || outcome === 'refused'
  if (answered && (await keepsAnswers(db))) await answerFor(db, intent_id, outcome === 'accepted' ? reference : null)
  await db.exec('set role uwu_ops')
  try {
    const { rows } = await db.query<{ written: boolean }>(`select public.ops_settle($1, $2, $3, $4) as written`, [
      intent_id,
      claim_version,
      outcome,
      outcome === 'accepted' ? reference : null,
    ])
    return rows[0]?.written ?? false
  } finally {
    await db.exec('reset role')
  }
}

/** A database built only as far as a migration before 0061 has receipts with no answer on them. */
async function keepsAnswers(db: PGlite): Promise<boolean> {
  const { rows } = await db.query<{ kept: boolean }>(
    `select to_regprocedure('public.ops_dispatch_answer(bigint, text, text, date)') is not null as kept`,
  )
  return rows[0]?.kept ?? false
}

/**
 * The receipt of an intent with the provider's answer on it, written straight as the tables' owner: for a test of what
 * comes after an answer, which has no wish, no limits and no order of its own to send. No reference is a refusal.
 */
export async function answerFor(db: PGlite, intent: number, reference: string | null): Promise<void> {
  await db.query(
    `insert into public.ops_dispatches as d
       (intent_id, org_id, kind, provider, product, region, monthly_cents, payment, answer, provider_ref, ends_on, answered_at)
     select i.id, i.org_id, i.kind, o.provider, o.product, o.region, o.cents, o.payment,
            case when $2::text is null then 'refused' else 'accepted' end, $2::text,
            case when i.kind = 'cancel' and $2::text is not null then current_date + 30 end, now()
       from public.ops_intents i
       left join (values ('create', 'contabo', 'V153', 'EU', 600, 'payment-1')) o (kind, provider, product, region, cents, payment)
         on o.kind = i.kind
      where i.id = $1
     on conflict (intent_id) do update
       set answer = excluded.answer, provider_ref = excluded.provider_ref, ends_on = excluded.ends_on, answered_at = excluded.answered_at`,
    [intent, reference],
  )
}

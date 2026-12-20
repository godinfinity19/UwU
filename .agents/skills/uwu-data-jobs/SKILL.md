---
name: uwu-data-jobs
description: Apply to UwUMat9 PostgreSQL, Supabase queries or RLS, cache usage, durable scheduling, payment and publication receipts, fairness and worker retries.
---

# Preserve one durable decision per external effect

- Start at the reader, writer, migration and existing SQL harness. Record actual grants, tenant key, constraints, expected fan-out and hottest query. Use a populated local fixture with a large and a small organization. Check both positive and negative membership cases and direct API access.
- Make a claim durable before calling an external system. Keep database transactions short. Fence each transition with tenant, target, generation, claim version, state and lease validity. Compare against database time. A lost lease cannot write progress or issue another action. Race a stalled worker against a successor in a test.
- Preserve existing video identity, first-run and no-backfill rules. Filter out held work before limiting. Include a stable tiebreaker and a fair cursor or equivalent due ordering. Test hot tenants, the first excluded item, cursor wraparound, replay and blocked destinations.
- Store an external intent independent of a worker lease. Before retrying a timeout reconcile provider acceptance. Do not infer a failed purchase or publication from a lost acknowledgement. A retry and an explicit republish have different semantics.
- Keep Redis disposable with tenant- and revision-specific keys, scoped readers, TTL jitter, bounded client pool, invalidation, single-flight and database overload protection. Compare a cold restart and full memory with the cache disabled. Never grant access on a stale cache hit.
- Rehearse schema changes in order and under the current repeat-application rule. Verify policy, locking and query plan before rollout. Report oldest eligible job, bytes read, attempts, duplicate effects and measured unit cost.

References include [PostgreSQL SELECT](https://www.postgresql.org/docs/current/sql-select.html), [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) and [Redis eviction](https://redis.io/docs/latest/develop/reference/eviction/).

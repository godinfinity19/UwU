import { GRANT, world } from '@/test/vault-world'
import { storeContract } from '@/test/vault-store-contract'
import { KEPT_ANSWER_MS } from './ledger'

storeContract('memory', async () => {
  const on = world([{ ...GRANT, expiresAt: 10 * KEPT_ANSWER_MS }])
  return {
    store: on.store,
    caller: { kind: 'consumer', org: GRANT.org, consumer: GRANT.consumer },
    revoke: async () => on.store.revoke(GRANT.id),
    age: async (ms) => void (on.clock += ms),
  }
})

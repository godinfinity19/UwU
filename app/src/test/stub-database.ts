import { vi } from 'vitest'

import type { DatabaseHome } from '@/lib/database/door'

/** A made-up home of the product's database, for tests that never reach it. */
export const TEST_DATABASE: Required<DatabaseHome> = {
  url: 'https://data.example.com',
  anonKey: 'own-anon',
  serviceKey: 'own-service',
  doorKey: 'own-door',
}

/** The setting that names the database, until `vi.unstubAllEnvs()`; null for an app that was given none. */
export function stubDatabase(home: DatabaseHome | null = TEST_DATABASE): void {
  vi.stubEnv('OWN_DATABASE', home ? JSON.stringify(home) : '')
}

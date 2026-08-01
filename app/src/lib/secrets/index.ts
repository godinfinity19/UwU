// Public API of the secrets vault (Constitution §2 — feature barrels).
export {
  SECRET_KEYS,
  getSecret,
  getSecretWithMeta,
  setSecret,
  hasSecret,
  listSecretKeys,
  findOrgsWithSecret,
  deleteSecret,
  type SecretKey,
  type SecretMeta,
} from './vault'

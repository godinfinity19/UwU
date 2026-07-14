// Public API of the secrets vault (Constitution §2 — feature barrels).
export {
  SECRET_KEYS,
  getSecret,
  setSecret,
  hasSecret,
  listSecretKeys,
  deleteSecret,
  type SecretKey,
  type SecretMeta,
} from './vault'

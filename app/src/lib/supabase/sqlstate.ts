/**
 * The Postgres error codes (SQLSTATE) the application answers by name. PostgREST
 * passes them through as `error.code`; matching on the message text instead
 * would break on the first wording change.
 */

/** A unique index refused the row — a taken slug or handle, a duplicate connection, a pending invitation that already exists. */
export const UNIQUE_VIOLATION = '23505'

/** A function refused a value it was handed — a request key `provision_org` has seen asking for another name (0037). */
export const INVALID_PARAMETER_VALUE = '22023'

/** A function refused because what it acts on is still in use — an erasure while the account is the last owner of an organization others use (0038). */
export const OBJECT_IN_USE = '55006'

/** Rows kept for good refuse a deletion — an erasure while an organization of the account alone keeps rights granted or Rust Ops' journal, its plan's `held` (0038). */
export const RESTRICT_VIOLATION = '23001'

/** A trigger of ours raised a plain exception — `guard_last_owner`, since an organization keeps at least one owner (0013). */
export const RAISE_EXCEPTION = 'P0001'

/** The statement ran past the time its role is given. */
export const STATEMENT_TIMEOUT = '57014'

/** Every refusal the application gives a person words for: an answer, not a fault. */
export const ANSWERED_BY_NAME: ReadonlySet<string> = new Set([UNIQUE_VIOLATION, INVALID_PARAMETER_VALUE, OBJECT_IN_USE, RESTRICT_VIOLATION, RAISE_EXCEPTION])

/** A table, a column or a function the database does not have: Postgres' "undefined" and PostgREST's "not in the schema cache". */
export const ABSENT_CODES: ReadonlySet<string> = new Set(['42P01', '42703', 'PGRST202', 'PGRST204', 'PGRST205'])

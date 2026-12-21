/**
 * The Postgres error codes (SQLSTATE) the application answers by name. PostgREST
 * passes them through as `error.code`; matching on the message text instead
 * would break on the first wording change.
 */

/** A unique index refused the row — a taken slug or handle, a duplicate connection, a pending invitation that already exists. */
export const UNIQUE_VIOLATION = '23505'

/** A function refused a value it was handed — a request key `provision_org` has seen asking for another name (0037). */
export const INVALID_PARAMETER_VALUE = '22023'

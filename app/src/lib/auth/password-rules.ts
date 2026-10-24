/**
 * The password lengths, with nothing else in the module — the sign-up form and
 * the change-password page show them in the browser, and importing them from
 * `password.ts` (which builds a zod schema) shipped zod to both pages
 * (ISSUES `ME-22`'s rule: a client import of a schema module ships the library).
 *
 * The ceiling is not a policy: Supabase Auth hashes with bcrypt, which reads
 * only the first 72 bytes, and refuses anything longer — so a longer
 * "password" would be silently truncated or rejected. Saying so up front is
 * kinder than either.
 */
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 72

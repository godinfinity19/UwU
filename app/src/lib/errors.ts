/**
 * An error whose message is safe to show the user (already friendly + localized).
 * Everything else is treated as internal: logged server-side, replaced with a
 * generic message before it reaches the client (Constitution §6).
 */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UserFacingError'
  }
}

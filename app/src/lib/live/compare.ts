/**
 * Whether two strings are equal, in a time that does not depend on where they
 * first differ, so a token or a signature is never guessed one character at a
 * time. Framework-free.
 */
export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let difference = 0
  for (let i = 0; i < a.length; i += 1) difference |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return difference === 0
}

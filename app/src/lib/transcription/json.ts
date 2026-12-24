/** What a body of text holds as JSON, or undefined when it is not JSON; an answer of `null` is `null`. */
export function jsonOf(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

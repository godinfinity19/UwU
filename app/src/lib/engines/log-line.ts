import type { EngineError } from '@/lib/engines/port';
import { oneLine } from '@/lib/text';

/** One line for the server's log: why an engine did not do what it was asked, in its kind and its own words. */
export function engineLine(error: EngineError): string {
  const status = error.kind === 'rejected' ? ` ${error.status}` : '';
  const said = 'detail' in error && error.detail ? `: ${oneLine(error.detail)}` : '';
  return `${error.kind}${status}${said}`;
}

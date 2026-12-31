import type { EditorPart } from './port';

/**
 * A clip's caption lines as the room's jobs read them: its hook is written from them (`story-hook.ts`) and their
 * spelling is put right by them (`caption-spelling.ts`), and both name a line by its number.
 */

/** One caption line of a clip, numbered from one, with its seconds on the clip's own clock (ADR-166). */
export type ClipLine = { readonly i: number; readonly from: number; readonly to: number; readonly text: string };

const tenths = (value: number): string => value.toFixed(1);

/** The lines as a model reads them: each with its number and its seconds on the clip's clock. */
export function linesPart(lines: readonly ClipLine[]): EditorPart {
  const listed = lines.map((line) => `${line.i}. [${tenths(line.from)} to ${tenths(line.to)}] ${line.text}`).join('\n');
  return { kind: 'text', text: `THE CLIP'S CAPTION LINES, numbered, each with its seconds on the clip's own clock:\n${listed}` };
}

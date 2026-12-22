import { fail, type ActionResult, type Failure, type Found } from '@/lib/action-result';
import { askOverHttp } from '@/lib/net/ask-over-http';
import { oneAtATime } from '@/lib/net/lanes';
import { within } from '@/lib/net/within';
import type { PublishingPlatform } from '@/types/db';

import { runReadAddress } from './clips-read';
import type { CoverMomentView, CoverView, HookView, WordsView } from './editor-actions';

/**
 * ── The editor, asked over HTTP (ADR-169, ADR-137, ADR-151) ─────────────────
 *
 * The server gives the writer two and a half minutes for one answer, and a page's server actions go one at a time:
 * the publish pressed while the writer worked waited for it. Each ask goes to `api/clips/[run]/editor/[ask]` instead,
 * beside the page's actions (`src/test/page-reads.test.ts` keeps their functions out of the page's code).
 *
 * **One clip is heard at a time.** The server holds a clip's small copy whole while it hands it to the editor (as much
 * as 48 MB, `HEARD_MAX_BYTES`), and an isolate has 128 MB for everyone: the page's line of actions kept that to one,
 * and this keeps it. A cover is painted from one frame, so it waits for nobody.
 *
 * **Nothing here is cut off.** Cloudflare may stop a request's work once its page has gone, and the server would not
 * take back the clip it lent the editor: an ask past its limit is given up on, and its answer dropped.
 */

/**
 * How long the page waits for one ask: six minutes. Past 400 seconds without a byte Cloudflare closes the connection
 * itself (its connection limits page, read 2026-12-22), so an answer later than that never reaches the page.
 */
export const EDITOR_LIMIT_MS = 6 * 60_000;

/** What a page may ask the editor for, by the last part of its address. */
export type EditorAskName = 'words' | 'hook' | 'moment' | 'cover';

export type EditorOverHttp = {
  /** a clip's words for the platforms named (`writeWords`) */
  readonly write: (runId: string, clip: number, platforms: readonly PublishingPlatform[], language?: string) => Promise<ActionResult<WordsView>>;
  /** the moment a clip's cover is painted from (`pickCoverMoment`) */
  readonly pick: (runId: string, clip: number) => Promise<ActionResult<CoverMomentView>>;
  /** the cover painted from the frame the page drew (`paintCover`) */
  readonly paint: (runId: string, frame: Blob) => Promise<ActionResult<CoverView>>;
  /**
   * a clip's hook line (`writeHook`). It throws when no answer came: the loop that writes a run's lines stops there,
   * since the burn they are for would find the same silence
   */
  readonly hook: (runId: string, clip: number) => Promise<ActionResult<HookView>>;
};

/** The page's asks. `tell` hears of each that got no answer: the person is told in the writer's words, and we are told too. */
export function editorOverHttp(fetcher: typeof fetch, tell: (ask: EditorAskName, error: unknown) => void): EditorOverHttp {
  const heardInTurn = oneAtATime();

  async function ask<T>(name: EditorAskName, runId: string, body: Blob, isValue: (value: unknown) => value is T): Promise<Found<T> | Failure> {
    try {
      return await within(EDITOR_LIMIT_MS, () => askOverHttp(fetcher, `${runReadAddress(runId)}/editor/${name}`, { method: 'POST', body }, isValue));
    } catch (error) {
      tell(name, error);
      throw error;
    }
  }
  const unanswered = (): Failure => fail('editor.err.unavailable');

  return {
    write: (runId, clip, platforms, language) => heardInTurn(() => ask('words', runId, jsonOf({ clip, platforms, language }), isWords)).catch(unanswered),
    pick: (runId, clip) => heardInTurn(() => ask('moment', runId, jsonOf({ clip }), isMoment)).catch(unanswered),
    paint: (runId, frame) => ask('cover', runId, frame, isCover).catch(unanswered),
    hook: (runId, clip) => heardInTurn(() => ask('hook', runId, jsonOf({ clip }), isHook)),
  };
}

const jsonOf = (asked: object): Blob => new Blob([JSON.stringify(asked)], { type: 'application/json' });

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isWords = (value: unknown): value is WordsView => isObject(value) && isObject(value.words) && isObject(value.held) && Array.isArray(value.sensitive);
const isHook = (value: unknown): value is HookView => isObject(value) && (value.hook === null || typeof value.hook === 'string') && typeof value.writer === 'boolean';
const isMoment = (value: unknown): value is CoverMomentView => isObject(value) && typeof value.atMs === 'number' && typeof value.face === 'boolean';
const isCover = (value: unknown): value is CoverView => isObject(value) && (typeof value.image === 'string' || typeof value.held === 'string');

import { CLIPS_POLL_MS, isEnded, isLastingReadFailure } from './clips-model';
import type { ClipsRunView } from './clips-actions';
import { followReads, type FollowReadsDeps, type ReadsFollow } from './follow-reads';

/** What following a run needs from the page: the read, timers, whether the page is in view, and where answers go. */
export type ClipsPollDeps<Timer> = Pick<FollowReadsDeps<ClipsRunView, Timer>, 'read' | 'began' | 'heard' | 'troubled' | 'setTimer' | 'clearTimer' | 'isVisible'>;

/**
 * Follow one run of clips: read it now, then every four seconds while it has not ended (`followReads`). A run that has
 * ended is not read again. The refusals that stop the following are those only a person cures
 * (`isLastingReadFailure`: the run is gone, or clips are set up or the engine connected again; never a sign-in, which
 * a passing failure to check it also says).
 */
export function followClipsRun<Timer>(deps: ClipsPollDeps<Timer>, ms: number = CLIPS_POLL_MS): ReadsFollow {
  return followReads({
    ...deps,
    nextAfter: (view) => (isEnded(view.status) ? null : ms),
    isLasting: isLastingReadFailure,
    unreachable: 'clips.run.unreachable',
    retryMs: ms,
  });
}

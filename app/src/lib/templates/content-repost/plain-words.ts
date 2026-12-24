import type { MessageKey } from '@/lib/messages';

/**
 * The words a clip is dropped for, a run ends with, or a kept clip carries for the owner to judge
 * (`addons/media/uwu_media`: each `Failed(...)` and `inspect.verdict`). A Map, never an object: a word from
 * outside must not reach a prototype (ISSUES `BUG-6`).
 */
export const PLAIN_WORDS: ReadonlyMap<string, MessageKey> = new Map<string, MessageKey>([
  ['bad-link', 'clips.why.bad-link'],
  ['bad-format', 'clips.why.bad-format'],
  // a clip length outside what the service makes (`kinds/clips.py`, ADR-165)
  ['bad-length', 'clips.why.bad-length'],
  ['video-unavailable', 'clips.why.video-unavailable'],
  // YouTube's own check of a server, which passes by itself: the workflow has asked again as often as it is set to
  ['youtube-asked-sign-in', 'clips.why.youtube-not-answering'],
  ['live-video', 'clips.why.live-video'],
  ['too-short', 'clips.why.too-short'],
  ['no-captions', 'clips.why.no-captions'],
  ['no-egress', 'clips.why.no-egress'],
  // a YouTube video asked of the link path (ADR-173): its file comes from its owner, never through yt-dlp
  ['youtube-official-only', 'clips.why.youtube-official-only'],
  // the owner's file held to what YouTube said of it (`clips/verify.py`): neither its size nor its length
  ['file-does-not-match', 'clips.why.file-does-not-match'],
  ['bad-owner-record', 'clips.why.bad-owner-record'],
  // a chunk of the owner's file the recogniser did not hear, or heard as no words (`clips/hear.py`)
  ['no-transcript', 'clips.why.no-transcript'],
  ['no-file', 'clips.why.no-file'],
  // a file Google hands over (`handover.py`, `far_archive.py`)
  ['no-address', 'clips.why.google-gone'],
  ['bad-address', 'clips.why.google-gone'],
  ['address-refused', 'clips.why.google-gone'],
  ['redirected', 'clips.why.google-gone'],
  ['not-a-range', 'clips.why.google-gone'],
  ['line-broke', 'clips.why.google-line'],
  ['fetch-slow', 'clips.why.google-slow'],
  ['bad-entry', 'clips.why.google-damaged'],
  ['bad-data', 'clips.why.google-damaged'],
  ['wrong-size', 'clips.why.google-damaged'],
  ['wrong-crc', 'clips.why.google-damaged'],
  ['no-room', 'clips.why.no-room'],
  ['disk-failed', 'clips.why.disk-failed'],
  // its run was over first, so nobody is told it
  ['ended', 'clips.why.abandoned'],
  ['file-late', 'clips.why.file-late'],
  ['download-failed', 'clips.why.download-failed'],
  ['yt-dlp-timeout', 'clips.why.download-slow'],
  ['yt-dlp-missing', 'clips.why.tool-missing'],
  ['ffmpeg-missing', 'clips.why.tool-missing'],
  ['opencv-missing', 'clips.why.tool-missing'],
  ['no-face-model', 'clips.why.tool-missing'],
  ['no-moments', 'clips.why.no-moments'],
  ['no-words', 'clips.why.no-words'],
  ['no-clock', 'clips.why.no-clock'],
  ['no-picture', 'clips.why.no-picture'],
  ['no-frame-rate', 'clips.why.no-picture'],
  ['proxy-unreadable', 'clips.why.no-picture'],
  ['no-presenter', 'clips.why.no-presenter'],
  ['nothing-kept', 'clips.why.nothing-kept'],
  ['ffmpeg-timeout', 'clips.why.render-slow'],
  ['ffmpeg-stopped', 'clips.why.render-stopped'],
  ['no-sound', 'clips.why.no-sound'],
  ['black-picture', 'clips.why.black-picture'],
  ['frozen-picture', 'clips.why.frozen-picture'],
  ['loudness-off', 'clips.why.loudness-off'],
  ['voice-not-cleaned', 'clips.why.voice-not-cleaned'],
  ['voice-off', 'clips.why.voice-off'],
  ['interrupted', 'clips.why.interrupted'],
  // a stepped run (ADR-163) whose workflow failed, or never asked for its next stage
  ['abandoned', 'clips.why.abandoned'],
  ['no-clips', 'clips.why.no-clips'],
  // a burn of a run's hook lines (`kinds/hooks.py`, ADR-141 #3, ADR-152); `not-stories` is a service older than
  // 0.7.0 asked to burn a clips run's lines
  ['not-stories', 'clips.why.not-stories'],
  ['unknown-format', 'clips.why.unknown-format'],
  ['source-gone', 'clips.why.source-gone'],
  ['bad-lines', 'clips.why.bad-lines'],
  ['unexpected', 'clips.why.unexpected'],
  ['unknown-layout', 'clips.why.unexpected'],
]);

/** "<stage>: <word>", as the media service ends a failed run (`runs.py`); either part may be missing. */
export function failureOf(error: string | null): { readonly stage: string | null; readonly word: string | null } {
  const text = error ?? '';
  const at = text.indexOf(': ');
  const stage = at < 0 ? '' : text.slice(0, at).trim();
  const word = (at < 0 ? text : text.slice(at + 2)).trim();
  return { stage: stage || null, word: word || null };
}

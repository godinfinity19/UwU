"""A clips run on its owner's own file (ADR-173, YT-9): what the run does in place of reading YouTube.

A YouTube video's run is made from the file its owner sent (`intake.py`), never from its link. Its first stages are
the lane's own: `receive` matches the file to what YouTube said of it (`clips/verify.py`), and `hear` cuts its sound
into chunks the run lends (`hear-<n>.mp3`). The run's workflow asks for each chunk to be heard, and this service sends
it to the control plane's model gateway (ADR-150, ADR-166, `asking.py`) and keeps what it was heard as with the run
(`heard-<n>`); the `pick` stage stitches those words
on the video's clock (`clips/hear.py`) and chooses from them as it chooses from YouTube's captions. The sections are
then cut from the file on this server (`clips/local.py`), with the same lead and tail a fetched section has, and every
stage after that is the clips kind's own. The file is let go as the run ends, however it ends: it was the owner's.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import TYPE_CHECKING, Mapping, Protocol, Sequence

from ..clips import hear, local, media, verify, youtube
from ..runs import Failed, Findings, Patience, UploadState, Work

if TYPE_CHECKING:
    from .clips import Clip

OWNER_FILE = 'owner-file'
"""The `source` a run names when it is made from its owner's file."""
STAGES = ('receive', 'hear', 'pick', 'fetch', 'words', 'frame', 'render', 'inspect', 'store')
EXPECTED_ONCE = {'receive': 5.0, 'hear': 60.0}
"""Not measured yet (W-214): a file whose size is the original's is matched without being read, and cutting the sound
of an hour into MP3 chunks is one decode of the hour's sound; the time the workflow takes to hear the chunks is the
gate's, not the stage's."""


class Files(Protocol):
    """Where a run's own file is kept until the run ends (`intake.Intake`)."""

    def file(self, run_id: str) -> Path | None: ...

    def patience(self, run_id: str, at: float | None = None) -> UploadState: ...

    def let_go(self, run_id: str) -> None: ...


def is_owner_file(given: Mapping[str, object]) -> bool:
    return given.get('source') == OWNER_FILE


class OwnerFile:
    """One run's lane on its owner's file: its stages before the pick, the words it picks from, and its sections."""

    def __init__(self, work: Work, files: Files | None, log: Path) -> None:
        self._work, self._files, self._log = work, files, log
        self._file: Path | None = None
        self._match: str | None = None
        self._duration, self._height = 0.0, 0
        self._chunks: list[hear.Chunk] = []

    def receive(self) -> None:
        """The run's whole file, matched to the record YouTube gave its owner: Failed('bad-owner-record') without one,
        Failed('no-file') when the file is not here, Failed('file-does-not-match') when it is another video. In a
        stepped run its gate waits for a file still coming in, and fails as `file-late` when it takes too long."""
        found = lambda: {'match': self._match, 'seconds': round(self._duration, 1), 'height': self._height}  # noqa: E731
        files, run_id = self._files, self._work.folder.name
        patience: Patience | None = (lambda at: files.patience(run_id, at)) if files is not None else None
        with self._work.stage('receive', found, patience=patience):
            owned = verify.owned_of(self._work.given)
            file = files.file(run_id) if files is not None else None
            if file is None:
                raise Failed('no-file')
            self._match = verify.check(file, owned, log=self._log)
            facts = media.probe(file, log=self._log)
            self._file, self._duration, self._height = file, float(facts['duration']), int(facts['height'])

    def lend_chunks(self) -> None:
        """Cut the file's sound into the chunks the run lends for its workflow to hear; the stage says each chunk's number,
        which its workflow splits into one ask a chunk."""
        with self._work.stage('hear', lambda: {'chunks': [{'n': chunk.n} for chunk in self._chunks]}):
            assert self._file is not None
            self._chunks = hear.chunks_of(self._duration)
            hear.cut(self._file, self._work.lent(), self._chunks, log=self._log)

    def facts(self) -> youtube.Facts:
        """The video as the pick reads it: its length, its height, and every chunk's words on its clock. Read inside
        the pick, once its workflow has handed every chunk; Failed('no-transcript') when one is missing."""
        heard: dict[int, object] = {}
        for chunk in self._chunks:
            path = self._work.handed_file(f'heard-{chunk.n}')
            if path is not None:
                heard[chunk.n] = json.loads(path.read_text(encoding='utf-8'))
        words = hear.stitch(self._chunks, heard)
        return youtube.Facts(duration=self._duration, heatmap=[], chapters=[], height=self._height, words=words)

    def cut_sections(self, clips: Sequence[Clip], lead: float, tail: float, small: str, findings: Findings) -> None:
        """Every clip's section and its small copy, cut from the file. A section that cannot be cut drops its clip; a
        small copy that cannot be cut drops nothing, and its clip's presenter is then found on the section itself."""
        with self._work.stage('fetch', findings):
            for done, clip in enumerate(clips, start=1):
                clip.folder.mkdir(parents=True, exist_ok=True)
                clip.file_start = max(0.0, clip.moment.start - lead)
                clip.file_end = min(self._duration, clip.moment.end + tail)
                clip.fetch_tries = 1
                self._cut(clip, clip.folder / small / 'section.mkv')
                self._work.at(done / len(clips))
            if all(clip.failure for clip in clips):
                raise Failed(clips[-1].failure or 'no-clips')

    def _cut(self, clip: Clip, small: Path) -> None:
        assert self._file is not None
        try:
            local.cut_section(self._file, clip.file_start, clip.file_end, clip.folder / 'section.mkv', log=self._log)
        except Failed as failure:
            clip.failure, clip.stage = failure.code, 'fetch'
            return
        try:
            local.cut_small(self._file, clip.file_start, clip.file_end, small, log=self._log)
        except Failed:
            return  # ffmpeg's own words are in the run's tool log; the presenter is found on the section
        clip.small = small

    def let_go(self) -> None:
        if self._files is not None:
            self._files.let_go(self._work.folder.name)

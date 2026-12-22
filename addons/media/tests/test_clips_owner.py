"""A clips run on its owner's own file (ADR-173, YT-9): received, matched, heard in chunks its workflow hears, and
cut on this server. YouTube is never asked anything, and the file goes when the run ends however it ends.

The steps are the same fakes as the clips kind's own tests (`test_clips_kind.Steps`); what is tested here is the
lane's own stages, their order, and what the run asks of the file.
"""
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.test_clips_kind import Steps, clip_number, is_small, moments
from uwu_media import api
from uwu_media.clips import hear, local, verify
from uwu_media.kinds import clips as kind
from uwu_media.progress import Plan
from uwu_media.runs import LENT_FILE, Failed, Run, Work

OWNER = {'fileSizeBytes': 812_334_112, 'durationMs': 1_500_000}
GIVEN = {'link': 'https://www.youtube.com/watch?v=abcdefghijk', 'source': 'owner-file', 'owner': OWNER}
SECONDS = 1500.0
"""Twenty-five minutes: three chunks of ten minutes at most."""


def heard(chunk: int) -> dict:
    """What a chunk was heard as, on its own clock: a word every half second of its first five minutes."""
    return {'words': [{'w': f'w{chunk}', 't0': 2.0 + i * 0.5, 't1': 2.3 + i * 0.5} for i in range(600)]}


class Files:
    """The intake as the kind sees it: a run's whole file, or none, and the runs whose file it let go."""

    def __init__(self, file: Path | None) -> None:
        self.whole, self.gone = file, []

    def file(self, run_id: str) -> Path | None:
        return self.whole

    def let_go(self, run_id: str) -> None:
        self.gone.append(run_id)


class OwnerFileLaneTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: __import__('shutil').rmtree(self.home, ignore_errors=True))
        self.file = self.home / 'the-owners-file'
        self.file.write_bytes(b'the video')
        self.files = Files(self.file)
        self.checked: list[Path] = []
        self.cut: list[tuple[str, float, float]] = []
        self.chunks: list[str] = []

    def start(self, steps: Steps, given: dict | None = None, *, chunks_heard: tuple = (1, 2, 3), match: str | Failed = 'original'):
        clips = kind.Clips('http://203.0.113.7:12323', jobs=steps.cleaner, files=self.files)
        given = dict(GIVEN) if given is None else given
        run = Run(id='r1', kind='clips', workflow_id='w', workflow_name=None, resume_url=None, given=given,
                  plan=Plan(clips.plan(given, {})), accepted_at=0.0)
        folder = self.home / 'runs' / 'r1'
        (folder / 'handed').mkdir(parents=True)
        for n in chunks_heard:
            (folder / 'handed' / f'heard-{n}.json').write_text(json.dumps(heard(n)), encoding='utf-8')
        for patch in steps.patches() + self.patches(steps, match):
            patch.start()
            self.addCleanup(patch.stop)
        return clips, run, folder, Work(run, folder, self.home, lambda: None)

    def patches(self, steps: Steps, match: str | Failed) -> list:
        def check(file, owned, *, log):
            self.checked.append(Path(file))
            if isinstance(match, Failed):
                raise match
            return match

        def cut_chunks(file, folder, chunks, *, log):
            for chunk in chunks:
                (Path(folder) / chunk.name).write_bytes(b'mp3')
                self.chunks.append(chunk.name)
            return [Path(folder) / chunk.name for chunk in chunks]

        def cut(small):
            def step(file, start, end, target, *, log):
                target = Path(target)
                steps.asked[clip_number(target)] = (start, end)
                self.cut.append(('small' if small else 'section', round(start, 3), round(end, 3)))
                steps._maybe_fail('small' if is_small(target) else 'fetch', target)
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(b'section')
            return step

        def never(*_, **__):
            raise AssertionError('YouTube is never asked anything on an owner file')

        def picked(words, heatmap, duration, **_):
            self.picked = (words, heatmap, duration)
            return moments(steps.count)

        return [
            mock.patch.object(verify, 'check', check),
            mock.patch.object(hear, 'cut', cut_chunks),
            mock.patch.object(local, 'cut_section', cut(False)),
            mock.patch.object(local, 'cut_small', cut(True)),
            mock.patch.object(kind.media, 'probe', lambda media, **_: (
                {'duration': SECONDS, 'width': 1920, 'height': 1080, 'fps': 30.0, 'start': 0.0, 'picture_start': 0.0}
                if Path(media) == self.file else
                {'duration': 80.0, 'width': 3840, 'height': 2160, 'fps': 30.0, 'start': 0.0, 'picture_start': 6.0})),
            mock.patch.object(kind.youtube, 'fetch_facts', never),
            mock.patch.object(kind.youtube, 'fetch_section', never),
            mock.patch.object(kind.pick, 'pick', picked),
        ]

    def test_the_plan_receives_and_hears_the_file_where_a_link_run_reads_youtube(self):
        clips = kind.Clips('', files=self.files)
        self.assertEqual([stage.id for stage in clips.plan(GIVEN, {})],
                         ['receive', 'hear', 'pick', 'fetch', 'words', 'frame', 'render', 'inspect', 'store'])
        self.assertEqual([stage.id for stage in clips.plan({'link': GIVEN['link']}, {})][0], 'fetch-info')

    def test_three_clips_are_made_from_the_owners_file_and_its_heard_words_and_the_file_goes_at_the_end(self):
        steps = Steps()
        clips, run, folder, work = self.start(steps)
        result = clips.do(work)
        self.assertEqual([c['file'] for c in result['clips']], ['clip-1.mp4', 'clip-2.mp4', 'clip-3.mp4'])
        self.assertEqual(self.checked, [self.file], 'the file is matched to what YouTube said of it, once')
        self.assertEqual(self.chunks, ['hear-1.mp3', 'hear-2.mp3', 'hear-3.mp3'])
        words, heatmap, duration = self.picked
        self.assertEqual((heatmap, duration), ([], SECONDS))
        self.assertEqual(len(words), 1800, 'every chunk heard, each word once, on the video clock')
        self.assertEqual(words[600], {'t0': 598.0 + 2.0, 't1': 598.0 + 2.3, 'w': 'w2'})
        self.assertEqual(self.cut[:2], [('section', 24.0, 102.0), ('small', 24.0, 102.0)],
                         'each section is cut from the file with the lead and tail a fetched one has')
        self.assertTrue(all(s['state'] == 'done' for s in run.plan.report()['stages']))
        self.assertEqual(self.files.gone, ['r1'])

    def test_a_file_that_never_arrived_fails_at_receive_and_nothing_is_heard(self):
        self.files.whole = None
        clips, run, folder, work = self.start(Steps())
        with self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual(failed.exception.code, 'no-file')
        self.assertEqual((self.checked, self.chunks), ([], []))
        self.assertEqual(self.files.gone, ['r1'])

    def test_a_file_that_is_not_the_channels_video_fails_at_receive(self):
        clips, run, folder, work = self.start(Steps(), match=Failed('file-does-not-match'))
        with self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual(failed.exception.code, 'file-does-not-match')
        self.assertEqual(self.chunks, [])
        failed_stage = [s['id'] for s in run.plan.report()['stages'] if s['state'] == 'failed']
        self.assertEqual(failed_stage, ['receive'])
        self.assertEqual(self.files.gone, ['r1'], 'a file that is not the video is not kept either')

    def test_a_chunk_its_workflow_never_handed_fails_the_pick_with_no_transcript(self):
        clips, run, folder, work = self.start(Steps(), chunks_heard=(1, 3))
        with self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual(failed.exception.code, 'no-transcript')
        self.assertEqual([s['id'] for s in run.plan.report()['stages'] if s['state'] == 'failed'], ['pick'])

    def test_the_chunks_are_lent_by_name_and_served_as_mp3(self):
        clips, run, folder, work = self.start(Steps(), chunks_heard=())
        with self.assertRaises(Failed):
            clips.do(work)
        for name in ('hear-1.mp3', 'hear-80.mp3', 'hear-999.mp3'):
            self.assertTrue(LENT_FILE.fullmatch(name), name)
        for name in ('hear-0.mp3', 'hear-1000.mp3', 'hear-01.mp3', 'hear-1.ogg', 'clip-1-sound.mp3'):
            self.assertFalse(LENT_FILE.fullmatch(name), name)
        self.assertEqual(api.FILE_TYPES['.mp3'], 'audio/mpeg')

    def test_a_run_without_the_owners_record_fails_before_the_file_is_read(self):
        given = {k: v for k, v in GIVEN.items() if k != 'owner'}
        clips, run, folder, work = self.start(Steps(), given)
        with self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual(failed.exception.code, 'bad-owner-record')
        self.assertEqual(self.checked, [])


if __name__ == '__main__':
    unittest.main()

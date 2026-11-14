"""The clips kind: its stages in order, a clip that fails dropped, the run failed only when none is left.

Every step is replaced by a fake here: the steps have their own tests, and what is tested here is the order
they are called in and what the run says and keeps.
"""
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from uwu_media.kinds import clips as kind
from uwu_media.progress import Plan
from uwu_media.runs import Failed, Run, Work

LINK = 'https://www.youtube.com/watch?v=abcdefghijk'
WORDS = [{'t0': i * 0.5, 't1': i * 0.5 + 0.4, 'w': 'كلمة'} for i in range(400)]


def moments(count: int) -> list[SimpleNamespace]:
    return [SimpleNamespace(start=30.0 + 100 * i, end=100.0 + 100 * i, score=1.0) for i in range(count)]


LEAD = 7.3
"""How long before its asked start a section's file begins here: at the sound's seek point, as on customer zero."""


class Steps:
    """Fakes for every step, recording the order they were called in. `fail` maps (step, clip number) to a word;
    `no_poster` names the clips whose poster ffmpeg leaves unwritten while saying it succeeded; `lost_clock` names
    the clips whose section came back with its clock restarted at zero."""

    def __init__(self, count: int = 3, fail: dict | None = None, checks: dict | None = None, no_poster: tuple = (),
                 lost_clock: tuple = ()) -> None:
        self.calls: list[str] = []
        self.count, self.fail, self.checks, self.no_poster = count, fail or {}, checks or {}, set(no_poster)
        self.lost_clock = set(lost_clock)
        self.rendered: list[Path] = []
        self.measured: list[tuple[Path, dict]] = []
        self.facts_handed: list[Path | None] = []
        self.asked: dict[int, tuple[float, float]] = {}
        self.sections: list[float] = []
        self.ranges: list[tuple[float, float]] = []

    def _number(self, path: Path) -> int:
        return int(next(part for part in reversed(path.parts) if part.startswith('clip-')).split('-')[1].split('.')[0])

    def _maybe_fail(self, step: str, path: Path) -> None:
        self.calls.append(f'{step}:{self._number(path)}')
        word = self.fail.get((step, self._number(path)))
        if word:
            raise Failed(word)

    def patches(self) -> list:
        def fetch_section(video, start, end, target, proxy, **kw):
            self.facts_handed.append(kw.get('facts'))
            self.asked[self._number(Path(target))] = (start, end)
            self._maybe_fail('fetch', Path(target))
            Path(target).write_bytes(b'section')

        def span(media, **_):
            """ffprobe's start and "duration" of a section: begun LEAD before its asked start, and ended where asked."""
            number = self._number(Path(media))
            start, end = self.asked[number]
            if number in self.lost_clock:
                return -0.007, end - start + LEAD
            return start - LEAD, end + 0.1

        def words_in_section(words, start, length):
            self.sections.append(start)
            return words[:200]

        def words_for(first, last, words):
            self.ranges.append((first, last))
            return 10, 150

        def render(source, target, layout, framing, intervals, captions, work, tight, **kw):
            Path(target).write_bytes(b'half a clip')  # what ffmpeg leaves behind when it stops partway
            self.rendered.append(Path(target))
            self._maybe_fail('render', Path(target))
            kw['progress'](0.5)
            Path(target).write_bytes(b'x' * 1000)

        def measure(video, **kw):
            self.measured.append((Path(video), kw))
            return {'n': self._number(Path(video)), 'duration': 68.4}

        def poster(args, **_):
            self._maybe_fail('poster', Path(args[-1]))
            if self._number(Path(args[-1])) not in self.no_poster:
                Path(args[-1]).write_bytes(b'jpg')

        def verdict(measured):
            return self.checks.get(measured['n'], [])

        return [
            mock.patch.object(kind.youtube, 'fetch_facts', lambda video, folder, proxy, **_: SimpleNamespace(duration=900.0, heatmap=[], words=WORDS)),
            mock.patch.object(kind.pick, 'pick', lambda *a, **k: moments(self.count)),
            mock.patch.object(kind.youtube, 'fetch_section', fetch_section),
            mock.patch.object(kind.media, 'span', span),
            mock.patch.object(kind.media, 'normalise', lambda source, target, **_: Path(target).write_bytes(b'src')),
            mock.patch.object(kind.media, 'probe', lambda media, **_: {'duration': 80.0, 'width': 3840, 'height': 2160, 'fps': 30.0,
                                                                       'start': 0.0, 'picture_start': 6.0}),
            mock.patch.object(kind.media, 'silences', lambda media, **_: []),
            mock.patch.object(kind.youtube, 'words_in_section', words_in_section),
            mock.patch.object(kind.timeline, 'words_for', words_for),
            mock.patch.object(kind.timeline, 'auto_edit', lambda words, a, b: {}),
            mock.patch.object(kind.timeline, 'plan_timeline', lambda facts, words, silences, edit: SimpleNamespace(
                start=6.0, end=76.0, intervals=[], ass='[Script Info]', output_length=68.4, tightened_seconds=1.6)),
            mock.patch.object(kind.framing, 'plan', lambda media, *a, **k: self._maybe_fail('frame', Path(media)) or {
                'follow': [0, 0, 1214, 2160], 'mode': 'stationary'}),
            mock.patch.object(kind.render, 'render', render),
            mock.patch.object(kind.inspect, 'measure', measure),
            mock.patch.object(kind.inspect, 'verdict', verdict),
            mock.patch.object(kind.media, 'run', poster),
        ]


class ClipsKindTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: __import__('shutil').rmtree(self.home, ignore_errors=True))

    def start(self, steps: Steps, given: dict | None = None):
        clips = kind.Clips('http://203.0.113.7:12323')
        given = {'link': LINK} if given is None else given
        run = Run(id='r1', kind='clips', workflow_id='w', workflow_name=None, resume_url=None, given=given,
                  plan=Plan(clips.plan(given, {})), accepted_at=0.0)
        folder = self.home / 'runs' / 'r1'
        folder.mkdir(parents=True)
        patches = steps.patches()
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)
        return clips, run, folder, Work(run, folder, self.home, lambda: None)

    def test_three_clips_go_through_every_stage_in_order(self):
        steps = Steps()
        clips, run, folder, work = self.start(steps)
        result = clips.do(work)
        self.assertEqual([c['file'] for c in result['clips']], ['clip-1.mp4', 'clip-2.mp4', 'clip-3.mp4'])
        self.assertEqual(result['dropped'], [])
        self.assertEqual(steps.calls[:3], ['fetch:1', 'fetch:2', 'fetch:3'])
        self.assertLess(steps.calls.index('fetch:3'), steps.calls.index('frame:1'))
        self.assertTrue(all(s['state'] == 'done' for s in run.plan.report()['stages']))
        self.assertFalse((folder / 'work').exists(), 'working files are removed when the run ends')
        self.assertTrue((folder / 'out' / 'clip-2.mp4').exists() and (folder / 'out' / 'clip-2.jpg').exists())
        first = result['clips'][0]
        self.assertEqual((first['n'], first['seconds'], first['bytes'], first['poster']), (1, 68.4, 1000, 'clip-1.jpg'))

    def test_a_clip_that_fails_is_dropped_and_the_others_go_on(self):
        clips, run, folder, work = self.start(Steps(fail={('render', 2): 'ffmpeg-stopped'}))
        result = clips.do(work)
        self.assertEqual([c['n'] for c in result['clips']], [1, 3])
        self.assertEqual(result['dropped'], [{'n': 2, 'stage': 'render', 'why': 'ffmpeg-stopped'}])

    def test_the_run_fails_where_every_clip_failed(self):
        steps = Steps(fail={('frame', n): 'no-presenter' for n in (1, 2, 3)})
        clips, run, folder, work = self.start(steps)
        with self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual(failed.exception.code, 'no-presenter')
        self.assertEqual(run.plan.stopped_in(), 'frame')
        self.assertFalse((folder / 'work').exists())

    def test_a_fatal_check_drops_the_clip_and_its_file(self):
        clips, run, folder, work = self.start(Steps(checks={1: ['loudness-off'], 3: ['no-sound']}))
        result = clips.do(work)
        self.assertEqual([(c['n'], c['checks']) for c in result['clips']], [(1, ['loudness-off']), (2, [])])
        self.assertEqual(result['dropped'], [{'n': 3, 'stage': 'inspect', 'why': 'no-sound'}])
        self.assertFalse((folder / 'out' / 'clip-3.mp4').exists())

    def test_a_clip_is_made_among_the_working_files_and_reaches_out_only_once_it_has_passed(self):
        steps = Steps()
        clips, run, folder, work = self.start(steps)
        result = clips.do(work)
        made = steps.rendered + [video for video, _ in steps.measured]
        self.assertEqual(len(made), 6)
        for path in made:
            self.assertTrue(path.is_relative_to(folder / 'work'), path)
        self.assertEqual(sorted(path.name for path in (folder / 'out').iterdir()),
                         ['clip-1.jpg', 'clip-1.mp4', 'clip-2.jpg', 'clip-2.mp4', 'clip-3.jpg', 'clip-3.mp4'])
        self.assertEqual([(c['file'], c['poster'], c['bytes']) for c in result['clips']],
                         [('clip-1.mp4', 'clip-1.jpg', 1000), ('clip-2.mp4', 'clip-2.jpg', 1000), ('clip-3.mp4', 'clip-3.jpg', 1000)])

    def test_a_dropped_clip_leaves_no_file_in_out_whatever_step_dropped_it(self):
        steps = Steps(count=5, fail={('render', 1): 'ffmpeg-stopped', ('poster', 3): 'ffmpeg-stopped'},
                      checks={2: ['no-sound']}, no_poster=(4,))
        clips, run, folder, work = self.start(steps, given={'link': LINK, 'count': 5})
        result = clips.do(work)
        self.assertEqual(result['dropped'], [
            {'n': 1, 'stage': 'render', 'why': 'ffmpeg-stopped'},  # half a clip was written
            {'n': 2, 'stage': 'inspect', 'why': 'no-sound'},
            {'n': 3, 'stage': 'inspect', 'why': 'ffmpeg-stopped'},  # its poster could not be made
            {'n': 4, 'stage': 'inspect', 'why': 'no-picture'},  # ffmpeg said it made the poster, and there is none
        ])
        self.assertEqual(sorted(path.name for path in (folder / 'out').iterdir()), ['clip-5.jpg', 'clip-5.mp4'])

    def test_what_the_check_of_a_clip_says_goes_to_the_runs_tool_log(self):
        steps = Steps(count=1)
        clips, run, folder, work = self.start(steps)
        clips.do(work)
        self.assertEqual([kw.get('log') for _, kw in steps.measured], [folder / 'tools.log'])

    def test_each_section_is_fetched_from_the_facts_the_run_fetched_once(self):
        steps = Steps()
        clips, run, folder, work = self.start(steps)
        clips.do(work)
        self.assertEqual(steps.facts_handed, [kind.youtube.facts_file(folder / 'work')] * 3)

    def test_the_words_are_placed_by_where_the_section_begins_in_the_videos_clock(self):
        steps = Steps(count=1)  # the moment runs from 30 s to 100 s of the video, so its section is asked from 24 s
        clips, run, folder, work = self.start(steps)
        clips.do(work)
        # the file began 7.3 s before its asked start, at the sound's seek point: 16.7 s into the video. Guessed
        # from the pauses within six seconds, that start was missed and the captions ran 7 s ahead of the speech
        self.assertEqual(steps.sections, [16.7])
        self.assertEqual(steps.ranges, [(13.3, 83.3)], 'the moment, in the section\'s own clock')

    def test_a_section_that_lost_the_videos_clock_is_dropped_before_a_word_is_placed(self):
        steps = Steps(lost_clock=(2,))
        clips, run, folder, work = self.start(steps)
        result = clips.do(work)
        self.assertEqual(result['dropped'], [{'n': 2, 'stage': 'words', 'why': 'no-clock'}])
        self.assertEqual([c['n'] for c in result['clips']], [1, 3])
        self.assertEqual(len(steps.sections), 2, 'no word of the video was placed on a clock nobody can read')

    def test_what_each_clip_was_made_from_stays_with_the_run_on_this_server(self):
        steps = Steps(count=2, fail={('frame', 2): 'no-presenter'})
        clips, run, folder, work = self.start(steps)
        clips.do(work)
        written = (folder / 'clips.json').read_text(encoding='utf-8')
        first, second = json.loads(written)
        self.assertEqual(first, {
            'n': 1, 'moment': [30.0, 100.0], 'asked': [24.0, 102.0], 'begins': 16.7, 'picture_from': 6.0,
            'seconds': 68.4, 'tightened': 1.6, 'frame': 'stationary', 'checks': [], 'dropped': None,
        })
        self.assertEqual((second['n'], second['begins'], second['dropped']), (2, 116.7, {'stage': 'frame', 'why': 'no-presenter'}))
        self.assertNotIn('كلمة', written, 'numbers and plain words only, never the video\'s own text')

    def test_a_run_that_fails_before_any_clip_still_says_so_in_its_facts(self):
        clips, run, folder, work = self.start(Steps(), given={'link': 42})
        with self.assertRaises(Failed):
            clips.do(work)
        self.assertEqual(json.loads((folder / 'clips.json').read_text(encoding='utf-8')), [])

    def test_a_link_that_is_not_text_fails_at_the_first_stage(self):
        clips, run, folder, work = self.start(Steps(), given={'link': 42})
        with self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual(failed.exception.code, 'bad-link')
        self.assertEqual(run.plan.stopped_in(), 'fetch-info')

    def test_a_sound_youtube_names_in_brackets_is_never_a_caption(self):
        seen = []
        clips, run, folder, work = self.start(Steps(count=1))
        tagged = [{'t0': 0.0, 't1': 0.5, 'w': '[موسيقى]'}, *WORDS[:150], {'t0': 99.0, 't1': 99.5, 'w': '[تصفيق]'}]
        with mock.patch.object(kind.youtube, 'words_in_section', lambda words, start, length: tagged), \
                mock.patch.object(kind.timeline, 'words_for', lambda a, b, words: seen.append(words) or (10, 140)):
            clips.do(work)
        self.assertEqual(len(seen[0]), 150)
        self.assertFalse(any(w['w'].startswith('[') for w in seen[0]))

    def test_the_plan_names_every_stage_and_scales_with_the_clips_asked_for(self):
        clips = kind.Clips('http://203.0.113.7:12323')
        three = {s.id: s.expected for s in clips.plan({'link': LINK}, {})}
        one = {s.id: s.expected for s in clips.plan({'link': LINK, 'count': 1}, {})}
        self.assertEqual(list(three), list(kind.STAGES))
        self.assertEqual(three['render'], 3 * one['render'])
        self.assertEqual(three['pick'], one['pick'])
        for odd in (0, 6, '3', True, None):
            self.assertEqual({s.id: s.expected for s in clips.plan({'count': odd}, {})}, three)


if __name__ == '__main__':
    unittest.main()

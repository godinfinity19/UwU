"""The clips kind: its stages in order, a clip that fails dropped, the run failed only when none is left.

Every step is replaced by a fake here: the steps have their own tests, and what is tested here is the order
they are called in and what the run says and keeps.
"""
import json
import math
import tempfile
import threading
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from tests.test_asking import parts
from uwu_media import asking
from uwu_media.asking import Send
from uwu_media.clips.edl import Interval
from uwu_media.clips.timeline import Timeline
from uwu_media.kinds import clips as kind
from uwu_media.progress import Plan
from uwu_media.runs import Cancelled, Failed, Run, Work
from uwu_media.sending import Answer
from uwu_media.steps import Steps as Gates

LINK = 'https://www.youtube.com/watch?v=abcdefghijk'
WORDS = [{'t0': i * 0.5, 't1': i * 0.5 + 0.4, 'w': 'كلمة'} for i in range(400)]


class KindClock:
    """`time` as the clips kind alone sees it: its pauses recorded, the rest the real module's. Patching `time.sleep`
    itself would record every thread's pause in this process, a thread an earlier test left running among them."""

    def __init__(self, slept: list[float]) -> None:
        self._slept = slept

    def sleep(self, seconds: float) -> None:
        self._slept.append(seconds)

    def __getattr__(self, name: str):
        return getattr(time, name)


def moments(count: int) -> list[SimpleNamespace]:
    return [SimpleNamespace(start=30.0 + 100 * i, end=100.0 + 100 * i, score=1.0) for i in range(count)]


def stories(count: int) -> list[SimpleNamespace]:
    return [SimpleNamespace(start=29.85 + 60 * i, end=59.85 + 60 * i, score=1.0) for i in range(count)]


LEAD = 7.3
"""How long before its asked start a section's file begins here: at the sound's seek point, as on customer zero."""
SMALL_LEAD = 2.1
"""And its small copy's file, which holds a picture alone and begins at that picture's own keyframe."""


def clip_number(path: Path) -> int:
    return int(next(part for part in reversed(path.parts) if part.startswith('clip-')).split('-')[1].split('.')[0])


def is_small(path: Path) -> bool:
    return kind.SMALL in path.parts


class Cleaner:
    """A stand-in for the folder shared with the cleaner (`voice.Jobs`). `there` is whether a cleaner is alive;
    `fails` names the clips whose voice it never gives back."""

    def __init__(self, there: bool = True, fails: tuple = ()) -> None:
        self.there, self.fails = there, set(fails)
        self.calls: list[str] = []
        self.asked: list[str] = []
        self.forgotten: list[str] = []
        self.stops: list = []
        self.waits: list[float] = []

    def open(self) -> bool:
        return self.there

    def ask(self, name: str, noisy: Path) -> bool:
        self.asked.append(name)
        self.calls.append(f'ask:{name}')
        return True

    def collect(self, name: str, target: Path, timeout: float = 0.0, stop=None) -> bool:
        self.calls.append(f'collect:{name}')
        self.stops.append(stop)
        self.waits.append(timeout)
        if int(name.rsplit('-', 1)[1]) in self.fails:
            return False
        Path(target).write_bytes(b'cleaned')
        return True

    def forget(self, name: str) -> None:
        self.forgotten.append(name)


class Steps:
    """Fakes for every step, recording the order they were called in. `fail` maps (step, clip number) to a word;
    `no_poster` and `no_preview` name the clips whose poster or small copy ffmpeg leaves unwritten while saying it
    succeeded; `lost_clock` names the clips whose section came back with its clock restarted at zero; `voice_off`
    those whose cleaned voice came back off the section's clock; `scenes` those looks, small copy or section, that
    find nobody to frame. A clip's sound is mastered on a thread of its
    own, beside the stages: between a `master` and the steps of other clips the order is not fixed, and no test
    reads one."""

    def __init__(self, count: int = 3, fail: dict | None = None, checks: dict | None = None, no_poster: tuple = (),
                 lost_clock: tuple = (), no_preview: tuple = (), voice_off: tuple = (), cleaner: Cleaner | None = None,
                 side_by_side: bool = False, fail_once: dict | None = None, scenes: tuple = ()) -> None:
        self.calls: list[str] = []
        self.scenes = set(scenes)
        self.layouts: dict[int, str] = {}
        self.fail_once = dict(fail_once or {})
        """Like `fail`, but each word is said once: the step's next call for that clip goes through."""
        self.side_by_side = side_by_side
        self.together = threading.Barrier(count, timeout=10) if side_by_side else None
        self.met: set[int] = set()
        self.count, self.fail, self.checks, self.no_poster = count, fail or {}, checks or {}, set(no_poster)
        self.lost_clock, self.no_preview, self.voice_off = set(lost_clock), set(no_preview), set(voice_off)
        self.cleaner = cleaner if cleaner is not None else Cleaner()
        self.cleaner.calls = self.calls  # one order of events for the steps and the cleaner
        self.rendered: list[Path] = []
        self.measured: list[tuple[Path, dict]] = []
        self.facts_handed: list[Path | None] = []
        self.asked: dict[int, tuple[float, float]] = {}
        self.pictures: dict[tuple[int, bool], str | None] = {}
        self.sections: list[float] = []
        self.ranges: list[tuple[float, float]] = []
        self.framed: list[tuple[Path, float, float]] = []
        self.mastered: dict[int, tuple[Path, bool]] = {}
        self.sounds: dict[int, Path] = {}
        self.previews: list[Path] = []
        self.captions: dict[int, str] = {}
        """The caption file each render was handed, as it stood when the encode began."""
        self.hooks: dict[int, str | None] = {}
        self.stills: dict[int, tuple[str, float, float, object]] = {}
        """The hook line each render was handed, as the subtitle file that draws it; None for a render handed none."""

    def _maybe_fail(self, step: str, path: Path) -> None:
        self.calls.append(f'{step}:{clip_number(path)}')
        word = self.fail_once.pop((step, clip_number(path)), None) or self.fail.get((step, clip_number(path)))
        if word:
            raise Failed(word)

    def patches(self) -> list:
        def fetch_section(video, start, end, target, proxy, **kw):
            target = Path(target)
            self.facts_handed.append(kw.get('facts'))
            self.asked[clip_number(target)] = (start, end)
            self.pictures[(clip_number(target), is_small(target))] = kw.get('picture')
            self._maybe_fail('small' if is_small(target) else 'fetch', target)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(b'section')

        def span(media, **_):
            """ffprobe's start and "duration" of a section: begun before its asked start, and ended where asked."""
            media = Path(media)
            number = clip_number(media)
            start, end = self.asked[number]
            if is_small(media):
                return start - SMALL_LEAD, end + 0.1
            if number in self.lost_clock:
                return -0.007, end - start + LEAD
            return start - LEAD, end + 0.1

        def words_in_section(words, start, length):
            self.sections.append(start)
            return words[:200]

        def words_for(first, last, words):
            self.ranges.append((first, last))
            return 10, 150

        def frame(media, start, end, width, height, folder, **_):
            media = Path(media)
            if self.together is not None and clip_number(media) not in self.met:
                self.met.add(clip_number(media))
                self.together.wait()  # passes only once every clip's presenter is being looked for at the same moment
            self.framed.append((media, round(start, 3), round(end, 3)))
            step = 'frame-small' if is_small(media) else 'frame'
            self._maybe_fail(step, media)
            if (step, clip_number(media)) in self.scenes:
                return {'follow': [1312, 0, 1214, 2160], 'panel': [900, 0, 2040, 2160], 'mode': 'scene'}
            return {'follow': [0, 0, 1214, 2160], 'mode': 'stationary'}

        def accept(noisy, cleaned, target):
            if clip_number(Path(target)) in self.voice_off:
                raise Failed('voice-off')
            Path(target).write_bytes(b'the voice')

        def master(sound, out, intervals, chain=None, one_channel=False, **_):
            self.mastered[clip_number(Path(out))] = (Path(sound), one_channel)
            self._maybe_fail('master', Path(out))
            Path(out).write_bytes(b'the sound')

        def render(source, target, layout, framing, intervals, captions, work, tight, *, sound, preview=None, progress, hook=None, **_):
            target = Path(target)
            self.layouts[clip_number(target)] = layout
            self.captions[clip_number(target)] = Path(captions).read_text(encoding='utf-8')
            self.hooks[clip_number(target)] = Path(hook).read_text(encoding='utf-8') if hook is not None else None
            target.write_bytes(b'half a clip')  # what ffmpeg leaves behind when it stops partway
            self.rendered.append(target)
            self.sounds[clip_number(target)] = Path(sound)
            self._maybe_fail('render', target)
            progress(0.5)
            target.write_bytes(b'x' * 1000)
            if preview is not None:
                self.previews.append(Path(preview))
                if clip_number(target) not in self.no_preview:
                    Path(preview).write_bytes(b'small copy')

        def measure(video, **kw):
            self.measured.append((Path(video), kw))
            return {'n': clip_number(Path(video)), 'duration': 68.4}

        def poster(args, **_):
            self._maybe_fail('poster', Path(args[-1]))
            if clip_number(Path(args[-1])) not in self.no_poster:
                Path(args[-1]).write_bytes(b'jpg')

        def verdict(measured):
            return list(self.checks.get(measured['n'], []))

        def still(media, out, layout, framing, source_time, output_time, captions, tight=(), **_):
            self.stills[clip_number(Path(out))] = (Path(media).name, round(source_time, 3), round(output_time, 3), captions)
            self._maybe_fail('still', Path(out))
            Path(out).write_bytes(b'jpg')

        # one at a time here, so the order of the calls is the order asked; `side_by_side` keeps the service's own numbers
        in_turn = [] if self.side_by_side else [mock.patch.object(kind, 'FETCHED_AT_ONCE', 1), mock.patch.object(kind, 'LIGHT_AT_ONCE', 1)]
        return in_turn + [
            mock.patch.object(kind, 'REFETCH_PAUSE_SECONDS', 0.0),
            mock.patch.object(kind.youtube, 'fetch_facts', lambda video, folder, proxy, **_: SimpleNamespace(
                duration=900.0, heatmap=[], chapters=[(0.0, 900.0, 'فصل')], height=2160, words=WORDS)),
            mock.patch.object(kind.pick, 'pick', lambda *a, **k: moments(self.count)),
            mock.patch.object(kind.youtube, 'fetch_section', fetch_section),
            mock.patch.object(kind.media, 'span', span),
            mock.patch.object(kind.media, 'normalise', lambda source, target, **_: Path(target).write_bytes(b'src')),
            mock.patch.object(kind.media, 'probe', lambda media, **_: {'duration': 80.0, 'width': 3840, 'height': 2160, 'fps': 30.0,
                                                                       'start': 0.0, 'picture_start': 6.0}),
            mock.patch.object(kind.media, 'silences', lambda media, **_: []),
            mock.patch.object(kind.voice, 'extract', lambda media, wav, **_: Path(wav).write_bytes(b'noisy')),
            mock.patch.object(kind.voice, 'accept', accept),
            mock.patch.object(kind.youtube, 'words_in_section', words_in_section),
            mock.patch.object(kind.timeline, 'words_for', words_for),
            mock.patch.object(kind.timeline, 'auto_edit', lambda words, a, b: {}),
            mock.patch.object(kind.timeline, 'plan_timeline', lambda facts, words, silences, edit: Timeline(
                start=6.0, end=76.0, intervals=[Interval(6.0, 74.4)], ass='[Script Info]', output_length=68.4, tightened_seconds=1.6, events=[
                    {'start': 0.2, 'end': 2.6, 'ar': 'كلمة كلمة كلمة', 'en': ''},
                    {'start': 2.6, 'end': 5.0, 'ar': '', 'en': 'three plain words'}])),
            mock.patch.object(kind.framing, 'plan', frame),
            mock.patch.object(kind.render, 'master', master),
            mock.patch.object(kind.render, 'render', render),
            mock.patch.object(kind.render, 'still', still),
            mock.patch.object(kind.inspect, 'measure', measure),
            mock.patch.object(kind.inspect, 'verdict', verdict),
            mock.patch.object(kind.media, 'run', poster),
        ]


def unsent(*_, **__) -> Answer:
    raise AssertionError('nothing leaves this server for a run that was handed no gateway')


class Speller:
    """The gateway's end of the spelling asks: `says` maps a clip's number to its answer, and every other clip's
    answer changes nothing."""

    def __init__(self, says: dict[int, Answer] | None = None) -> None:
        self.says = says or {}
        self.asked: dict[int, dict] = {}

    def __call__(self, url: str, body: bytes, content_type: str, seconds: float | None = None) -> Answer:
        form = {name: value for name, (_, _, value) in parts(body, content_type).items()}
        said = json.loads(form['lines'])
        self.asked[said['n']] = {'url': url, 'pass': form['pass'].decode(), 'shape': form['shape'].decode(),
                                 'sound': form['sound'], 'said': said}
        return self.says.get(said['n']) or spelt(said['n'], [], 0)


def spelt(n: int, lines: list[dict], corrected: int, refused: int = 0) -> Answer:
    return Answer(200, json.dumps({'n': n, 'lines': lines, 'corrected': corrected, 'refused': refused}).encode())


SPELL = {'words': {'spell': {'url': 'https://app.example/api/engine-model', 'pass': 'a-sealed-pass'}}}
"""What a workflow hands the words stage so that its captions' spelling is asked for."""


class ClipsKindTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: __import__('shutil').rmtree(self.home, ignore_errors=True))

    def start(self, steps: Steps, given: dict | None = None, send: Send = unsent):
        clips = kind.Clips('http://203.0.113.7:12323', jobs=steps.cleaner, send=send)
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
        self.assertEqual(steps.calls[:6], ['fetch:1', 'fetch:2', 'fetch:3', 'small:1', 'small:2', 'small:3'],
                         'the sections are asked for first: a clip cannot be made without its section')
        self.assertLess(steps.calls.index('small:3'), steps.calls.index('frame-small:1'))
        self.assertTrue(all(s['state'] == 'done' for s in run.plan.report()['stages']))
        self.assertFalse((folder / 'work').exists(), 'working files are removed when the run ends')
        self.assertTrue(all((folder / 'out' / name).exists() for name in ('clip-2.mp4', 'clip-2.jpg', 'clip-2-preview.mp4')))
        first = result['clips'][0]
        self.assertEqual((first['n'], first['seconds'], first['bytes'], first['poster'], first['preview'], first['checks']),
                         (1, 68.4, 1000, 'clip-1.jpg', 'clip-1-preview.mp4', []))

    def test_the_light_stages_work_their_clips_side_by_side_and_the_render_one_at_a_time(self):
        # reading a section's words, finding its presenter and checking the finished clip each keep one processor
        # busy on a server with six; the render keeps them all busy by itself
        steps = Steps(side_by_side=True, fail={('frame-small', 2): 'proxy-unreadable', ('frame', 2): 'proxy-unreadable'})
        clips, run, folder, work = self.start(steps)
        result = clips.do(work)  # the frame fake lets go only once three clips are in it together
        self.assertEqual([c['n'] for c in result['clips']], [1, 3])
        self.assertEqual(result['dropped'], [{'n': 2, 'stage': 'frame', 'why': 'proxy-unreadable'}])
        renders = [call for call in steps.calls if call.startswith('render:')]
        self.assertEqual(renders, ['render:1', 'render:3'])
        self.assertEqual(sorted(path.name for path in (folder / 'out').iterdir()),
                         ['clip-1-preview.mp4', 'clip-1.jpg', 'clip-1.mp4', 'clip-3-preview.mp4', 'clip-3.jpg', 'clip-3.mp4'])
        self.assertTrue(all(s['state'] == 'done' for s in run.plan.report()['stages']))

    def test_a_light_stage_whose_every_clip_fails_side_by_side_still_fails_the_run_with_its_word(self):
        steps = Steps(side_by_side=True, fail={(step, n): 'proxy-unreadable' for n in (1, 2, 3) for step in ('frame', 'frame-small')})
        clips, run, folder, work = self.start(steps)
        with self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual((failed.exception.code, run.plan.stopped_in()), ('proxy-unreadable', 'frame'))

    def test_a_light_stage_stopped_half_way_begins_none_of_the_clips_still_in_line(self):
        told, begun = threading.Event(), []

        def stop(_share):
            told.set()
            raise Cancelled()

        def step(clip, _progress):
            begun.append(clip.n)
            if clip.n > 1:  # at work while the stop comes: it is finished, and nothing after it is begun
                told.wait(5)
                time.sleep(0.05)

        clips = [SimpleNamespace(n=n) for n in range(1, 7)]
        with self.assertRaises(Cancelled):
            kind._side_by_side(SimpleNamespace(at=stop), 'frame', clips, step, 1)
        self.assertEqual(begun, [1, 2])

    def test_a_clip_that_fails_is_dropped_and_the_others_go_on(self):
        clips, run, folder, work = self.start(Steps(fail={('render', 2): 'ffmpeg-stopped'}))
        result = clips.do(work)
        self.assertEqual([c['n'] for c in result['clips']], [1, 3])
        self.assertEqual(result['dropped'], [{'n': 2, 'stage': 'render', 'why': 'ffmpeg-stopped'}])

    def test_the_run_fails_where_every_clip_failed(self):
        steps = Steps(fail={(step, n): 'proxy-unreadable' for n in (1, 2, 3) for step in ('frame', 'frame-small')})
        clips, run, folder, work = self.start(steps)
        with self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual(failed.exception.code, 'proxy-unreadable')
        self.assertEqual(run.plan.stopped_in(), 'frame')
        self.assertFalse((folder / 'work').exists())

    def test_a_section_refused_once_is_fetched_again_alone_after_the_others_and_its_clip_is_kept(self):
        # YouTube's video servers refused two sections of ten on 2026-12-15 (dev run 88: ffmpeg's HTTP error, exit
        # code 8) while the other eight arrived: a refusal of one download, not of the address
        steps = Steps(count=3, fail_once={('fetch', 2): 'download-failed'})
        clips, run, folder, work = self.start(steps)
        slept: list[float] = []
        with mock.patch.object(kind, 'REFETCH_PAUSE_SECONDS', 12.5), mock.patch.object(kind, 'time', KindClock(slept)):
            # another thread pausing meanwhile is not the run's pause: a thread an earlier test left polling did
            # exactly this under the whole suite (ME-233)
            neighbour = threading.Thread(target=time.sleep, args=(0.001,))
            neighbour.start()
            neighbour.join()
            result = clips.do(work)
        fetched = [call for call in steps.calls if call.split(':')[0] in ('fetch', 'small')]
        self.assertEqual(fetched, ['fetch:1', 'fetch:2', 'fetch:3', 'small:1', 'small:2', 'small:3', 'fetch:2'])
        self.assertEqual(slept, [12.5], 'a pause before the second try, once whatever how many are tried again')
        self.assertEqual(([clip['n'] for clip in result['clips']], result['dropped']), ([1, 2, 3], []))
        facts = json.loads((folder / 'clips.json').read_text(encoding='utf-8'))
        self.assertEqual([fact['fetch_tries'] for fact in facts], [1, 2, 1])

    def test_a_section_refused_twice_drops_its_clip_and_one_that_ran_out_of_time_is_not_asked_again(self):
        steps = Steps(count=3, fail={('fetch', 2): 'download-failed'})
        clips, run, folder, work = self.start(steps)
        result = clips.do(work)
        self.assertEqual(steps.calls.count('fetch:2'), 2)
        self.assertEqual(result['dropped'], [{'n': 2, 'stage': 'fetch', 'why': 'download-failed'}])
        steps = Steps(count=3, fail={('fetch', 2): 'yt-dlp-timeout'})
        clips, run, folder, work = self._again(steps)
        result = clips.do(work)
        self.assertEqual(steps.calls.count('fetch:2'), 1, 'half an hour more for a section that took half an hour already is not spent')
        self.assertEqual(result['dropped'], [{'n': 2, 'stage': 'fetch', 'why': 'yt-dlp-timeout'}])

    def test_a_section_that_cannot_be_fetched_drops_its_clip_and_the_run_fails_when_none_can(self):
        clips, run, folder, work = self.start(Steps(fail={('fetch', 2): 'download-failed'}))
        result = clips.do(work)
        self.assertEqual(result['dropped'], [{'n': 2, 'stage': 'fetch', 'why': 'download-failed'}])
        self.assertEqual([c['n'] for c in result['clips']], [1, 3])
        clips, run, folder, work = self._again(Steps(fail={('fetch', n): 'download-failed' for n in (1, 2, 3)}))
        with self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual((failed.exception.code, run.plan.stopped_in()), ('download-failed', 'fetch'))

    def _again(self, steps: Steps, given: dict | None = None):
        """Another run in the same test: the one before it has its patches stopped, and this one a home of its own."""
        mock.patch.stopall()
        self.home = Path(tempfile.mkdtemp())
        self.addCleanup(lambda home=self.home: __import__('shutil').rmtree(home, ignore_errors=True))
        return self.start(steps, given)

    def test_a_fatal_check_drops_the_clip_and_its_file(self):
        clips, run, folder, work = self.start(Steps(checks={1: ['loudness-off'], 3: ['no-sound']}))
        result = clips.do(work)
        self.assertEqual([(c['n'], c['checks']) for c in result['clips']], [(1, ['loudness-off']), (2, [])])
        self.assertEqual(result['dropped'], [{'n': 3, 'stage': 'inspect', 'why': 'no-sound'}])
        self.assertFalse((folder / 'out' / 'clip-3.mp4').exists())
        self.assertFalse((folder / 'out' / 'clip-3-preview.mp4').exists(), 'nor the small copy its encode wrote beside it')

    def test_a_clip_is_made_among_the_working_files_and_reaches_out_only_once_it_has_passed(self):
        steps = Steps()
        clips, run, folder, work = self.start(steps)
        result = clips.do(work)
        made = steps.rendered + [video for video, _ in steps.measured] + steps.previews + list(steps.sounds.values())
        self.assertEqual(len(made), 12)
        for path in made:
            self.assertTrue(path.is_relative_to(folder / 'work'), path)
        self.assertEqual(sorted(path.name for path in (folder / 'out').iterdir()),
                         ['clip-1-preview.mp4', 'clip-1.jpg', 'clip-1.mp4', 'clip-2-preview.mp4', 'clip-2.jpg', 'clip-2.mp4',
                          'clip-3-preview.mp4', 'clip-3.jpg', 'clip-3.mp4'])
        self.assertEqual([(c['file'], c['poster'], c['preview'], c['bytes']) for c in result['clips']],
                         [(f'clip-{n}.mp4', f'clip-{n}.jpg', f'clip-{n}-preview.mp4', 1000) for n in (1, 2, 3)])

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
        self.assertEqual(sorted(path.name for path in (folder / 'out').iterdir()), ['clip-5-preview.mp4', 'clip-5.jpg', 'clip-5.mp4'])

    def test_a_clip_whose_small_copy_was_not_written_is_kept_and_names_none(self):
        clips, run, folder, work = self.start(Steps(count=2, no_preview=(1,)))
        result = clips.do(work)
        self.assertEqual([(c['n'], c['preview']) for c in result['clips']], [(1, None), (2, 'clip-2-preview.mp4')])
        self.assertTrue((folder / 'out' / 'clip-1.mp4').exists())

    def test_the_picture_is_looked_at_in_the_small_copy_and_in_the_clip_itself_when_there_is_none(self):
        steps = Steps(count=2, no_preview=(1,))
        clips, run, folder, work = self.start(steps)
        clips.do(work)
        work_folder = folder / 'work'
        self.assertEqual([(video, kw.get('checked')) for video, kw in steps.measured], [
            (work_folder / 'clip-1' / 'clip-1.mp4', None),
            (work_folder / 'clip-2' / 'clip-2.mp4', work_folder / 'clip-2' / 'clip-2-preview.mp4'),
        ])

    def test_what_the_check_of_a_clip_says_goes_to_the_runs_tool_log(self):
        steps = Steps(count=1)
        clips, run, folder, work = self.start(steps)
        clips.do(work)
        self.assertEqual([kw.get('log') for _, kw in steps.measured], [folder / 'tools.log'])

    def test_each_section_and_its_small_copy_are_fetched_from_the_facts_the_run_fetched_once(self):
        steps = Steps()
        clips, run, folder, work = self.start(steps)
        clips.do(work)
        self.assertEqual(steps.facts_handed, [kind.youtube.facts_file(folder / 'work')] * 6)

    def test_a_run_fetches_4k_unless_it_is_asked_for_the_faster_or_the_full_hd_picture(self):
        for given, lines in (({}, 2160), ({'quality': 'max'}, 2160), ({'quality': 'fast'}, 1440), ({'quality': 'fhd'}, 1080),
                             ({'quality': 'ultra'}, 2160), ({'quality': 7}, 2160)):
            with self.subTest(given=given):
                steps = Steps(count=1)
                clips, run, folder, work = self._again(steps, {'link': LINK, 'count': 1, **given})
                clips.do(work)
                self.assertEqual(steps.pictures[(1, False)], kind.youtube.section_picture(lines))
                self.assertIn(f'[height<={lines}]', steps.pictures[(1, False)])
                self.assertEqual(steps.pictures[(1, True)], kind.youtube.SMALL_PICTURE, 'the small copy is the same whatever the clip is cut from')

    def test_the_presenter_is_found_on_the_small_copy_on_its_own_clock(self):
        steps = Steps(count=1)
        clips, run, folder, work = self.start(steps)
        clips.do(work)
        # the section's file begins 7.3 s before the asked start and the small copy's 2.1 s before it, so the
        # clip's stretch (6.0 to 76.0 s of the section) lies 5.2 s earlier in the small copy
        self.assertEqual(steps.framed, [(folder / 'work' / 'clip-1' / kind.SMALL / 'src.mkv', 0.8, 70.8)])

    def test_a_small_copy_that_fails_or_shows_no_presenter_sends_the_look_to_the_section(self):
        for fail, scenes in (({('small', 1): 'download-failed'}, ()), ({('frame-small', 1): 'proxy-unreadable'}, ()), ({}, (('frame-small', 1),))):
            with self.subTest(fail=fail, scenes=scenes):
                steps = Steps(count=1, fail=fail, scenes=scenes)
                clips, run, folder, work = self._again(steps)
                result = clips.do(work)
                self.assertEqual([c['n'] for c in result['clips']], [1], 'the clip is not lost with its small copy')
                self.assertEqual(steps.framed[-1], (folder / 'work' / 'clip-1' / 'src.mkv', 6.0, 76.0))
                facts = json.loads((folder / 'clips.json').read_text(encoding='utf-8'))[0]
                self.assertEqual((facts['framed_on'], facts['frame'], steps.layouts), ('section', 'stationary', {1: 'follow'}))

    def test_a_clip_whose_section_shows_nobody_either_is_made_as_a_panel_and_lends_its_painter_nothing(self):
        # a table of cards: refused until media 0.16.0, on the video Google's reviewer is given. Its painter would be
        # told to keep the speaker large in a picture that has none, so it is shown nothing, and the poster stands
        steps = Steps(count=2, scenes=(('frame-small', 2), ('frame', 2)))
        clips, run, folder, work = self.start(steps)
        run.handed = {'words': {'lend': True}}
        with mock.patch.object(kind.render, 'heard', lambda sound, out, intervals, **_: Path(out).write_bytes(b'RIFF')):
            result = clips.do(work)
        self.assertEqual(([c['n'] for c in result['clips']], result['dropped']), ([1, 2], []))
        self.assertEqual(steps.layouts, {1: 'follow', 2: 'panel'})
        self.assertEqual([facts['frame'] for facts in json.loads((folder / 'clips.json').read_text(encoding='utf-8'))], ['stationary', 'scene'])
        self.assertEqual(sorted(path.name for path in (folder / 'lent').glob('*.jpg')), ['clip-1-frame.jpg'])
        self.assertEqual(result['clips'][1]['poster'], 'clip-2.jpg')

    def test_each_sections_voice_is_handed_over_before_any_render_and_used_when_it_is_back(self):
        steps = Steps()
        clips, run, folder, work = self.start(steps)
        result = clips.do(work)
        self.assertEqual(steps.cleaner.asked, ['r1-1', 'r1-2', 'r1-3'])
        self.assertLess(steps.calls.index('ask:r1-3'), steps.calls.index('render:1'), 'the cleaner works while the earlier stages do')
        self.assertLess(steps.calls.index('collect:r1-2'), steps.calls.index('render:2'))
        self.assertEqual(steps.mastered, {n: (folder / 'work' / f'clip-{n}' / 'voice.wav', True) for n in (1, 2, 3)},
                         'from the cleaned voice, which is on one channel')
        self.assertEqual([c['checks'] for c in result['clips']], [[], [], []])

    def test_each_clips_sound_is_mastered_ahead_of_its_render_and_given_to_it_ready(self):
        steps = Steps()
        clips, run, folder, work = self.start(steps)
        clips.do(work)
        for n in (1, 2, 3):
            self.assertLess(steps.calls.index(f'master:{n}'), steps.calls.index(f'render:{n}'))
        self.assertLess(steps.calls.index('ask:r1-3'), steps.calls.index('master:1'), 'no sound is mastered before every section has its words')
        self.assertEqual(steps.sounds, {n: folder / 'work' / f'clip-{n}' / 'sound.wav' for n in (1, 2, 3)})

    def test_a_clip_whose_sound_cannot_be_mastered_is_dropped_where_its_render_would_start(self):
        clips, run, folder, work = self.start(Steps(fail={('master', 2): 'ffmpeg-stopped'}))
        result = clips.do(work)
        self.assertEqual(result['dropped'], [{'n': 2, 'stage': 'render', 'why': 'ffmpeg-stopped'}])
        self.assertEqual([c['n'] for c in result['clips']], [1, 3])

    def test_a_run_that_ends_early_stops_waiting_for_voices_and_leaves_no_work_behind(self):
        class Silent(Cleaner):
            """A cleaner that never answers: a voice is waited for until the wait is told the run has ended."""

            def collect(self, name, target, timeout=0.0, stop=None):
                self.stops.append(stop)
                return not stop.wait(30)

        steps = Steps(cleaner=Silent(), fail={(step, n): 'proxy-unreadable' for n in (1, 2, 3) for step in ('frame', 'frame-small')})
        clips, run, folder, work = self.start(steps)
        began = time.monotonic()
        with self.assertRaises(Failed):
            clips.do(work)
        self.assertLess(time.monotonic() - began, 10, 'the run did not sit out a voice nobody will use')
        self.assertTrue(all(stop.is_set() for stop in steps.cleaner.stops), 'every wait was told the run had ended')
        self.assertEqual([thread.name for thread in threading.enumerate() if thread.name.startswith('clip-sound')], [])
        self.assertFalse(any(call.startswith(('render:', 'master:')) for call in steps.calls))
        self.assertFalse((folder / 'work').exists())

    def test_a_voice_that_does_not_come_back_or_is_off_the_clock_costs_the_clip_its_cleaning_alone(self):
        steps = Steps(cleaner=Cleaner(fails=(2,)), voice_off=(3,))
        clips, run, folder, work = self.start(steps)
        result = clips.do(work)
        self.assertEqual(result['dropped'], [])
        self.assertEqual([(c['n'], c['checks']) for c in result['clips']],
                         [(1, []), (2, [kind.VOICE_AS_RECORDED]), (3, [kind.VOICE_AS_RECORDED])])
        source = lambda n: (folder / 'work' / f'clip-{n}' / 'src.mkv', False)  # noqa: E731
        self.assertEqual((steps.mastered[2], steps.mastered[3]), (source(2), source(3)), 'mastered from the section\'s own sound')
        kept = json.loads((folder / 'clips.json').read_text(encoding='utf-8'))
        self.assertEqual([clip['voice'] for clip in kept], ['cleaned', 'as-recorded', 'as-recorded'])

    def test_a_server_with_no_cleaner_asks_nothing_waits_for_nothing_and_says_so(self):
        steps = Steps(count=2, cleaner=Cleaner(there=False))
        clips, run, folder, work = self.start(steps)
        result = clips.do(work)
        self.assertEqual(steps.cleaner.asked, [])
        self.assertFalse(any(call.startswith('collect:') for call in steps.calls))
        self.assertEqual([c['checks'] for c in result['clips']], [[kind.VOICE_AS_RECORDED]] * 2)

    def test_nothing_of_a_run_is_left_with_the_cleaner_however_the_run_ends(self):
        steps = Steps(fail={('render', n): 'ffmpeg-stopped' for n in (1, 2, 3)})
        clips, run, folder, work = self.start(steps)
        with self.assertRaises(Failed):
            clips.do(work)
        self.assertEqual(sorted(set(steps.cleaner.forgotten)), ['r1-1', 'r1-2', 'r1-3'])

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
        steps = Steps(count=2, fail={('frame', 2): 'proxy-unreadable', ('frame-small', 2): 'proxy-unreadable'})
        clips, run, folder, work = self.start(steps)
        clips.do(work)
        written = (folder / 'clips.json').read_text(encoding='utf-8')
        first, second = json.loads(written)
        self.assertEqual(first, {
            'n': 1, 'quality': 'max', 'moment': [30.0, 100.0], 'asked': [24.0, 102.0], 'fetch_tries': 1, 'begins': 16.7, 'picture_from': 6.0,
            'source': [3840, 2160, 30.0], 'seconds': 68.4, 'tightened': 1.6, 'frame': 'stationary', 'framed_on': 'small-copy',
            'voice': 'cleaned', 'hook': None, 'spelling': None, 'checks': [], 'poster': {'at': 1.0, 'why': 'no-frames'}, 'thumb': False, 'dropped': None,
        })
        self.assertEqual((second['n'], second['begins'], second['dropped']), (2, 116.7, {'stage': 'frame', 'why': 'proxy-unreadable'}))
        self.assertNotIn('كلمة', written, 'numbers and plain words only, never the video\'s own text')

    def test_a_stepped_run_wakes_each_stage_with_what_it_found_in_numbers_and_plain_words(self):
        steps = Steps(count=2, fail={('frame', 2): 'proxy-unreadable', ('frame-small', 2): 'proxy-unreadable'})
        clips, run, folder, _ = self.start(steps)
        run.stepped, run.steps = True, Gates(run.plan.names())
        for name in run.plan.names():
            run.steps.ask(name)  # the workflow has asked for every stage: the run flows through its gates
        woken: list[tuple[str, dict]] = []
        work = Work(run, folder, self.home, lambda: None, lambda step, found: woken.append((step, found)))
        result = clips.do(work)
        self.assertEqual([step for step, _ in woken], ['fetch-info', 'pick', 'fetch', 'words', 'frame', 'render', 'inspect'],
                         'every stage but the last, whose end the run\'s own end carries')
        found = dict(woken)
        self.assertEqual(found['fetch-info'], {'video': {'seconds': 900.0, 'words': 400, 'chapters': 1, 'replayCurve': False, 'height': 2160}})
        self.assertEqual(found['pick'], {'moments': [{'n': 1, 'from': 30.0, 'to': 100.0, 'score': 1.0},
                                                     {'n': 2, 'from': 130.0, 'to': 200.0, 'score': 1.0}]})
        self.assertEqual([clip['voice'] for clip in found['words']['clips']], [None, None], 'no sound is mastered before the words')
        self.assertEqual(found['frame']['clips'][1]['dropped'], {'stage': 'frame', 'why': 'proxy-unreadable'})
        self.assertEqual(found['inspect']['clips'][0]['seconds'], result['clips'][0]['seconds'])
        self.assertNotIn('كلمة', json.dumps(woken, ensure_ascii=False), 'never a word of the video, nor a chapter\'s title')
        self.assertNotIn('فصل', json.dumps(woken, ensure_ascii=False))

    def test_the_last_stage_sets_each_clips_words_on_the_scene_its_workflow_handed(self):
        # a thumbnail is the painted scene with the words the room passed set on it (ADR-167); a clip handed no
        # scene, or words that cannot be read, keeps its poster alone
        steps = Steps(count=3)
        clips, run, folder, work = self.start(steps)
        run.handed = {'store': {'thumbs': [
            {'n': 1, 'words': 'هياخد خطوة؟', 'band': 'top', 'lettering': 'gold'},
            {'n': 2, 'words': 'بلا مشهد', 'band': 'lower', 'lettering': 'brush'},
            {'n': 3, 'words': 'x', 'band': 'middle', 'lettering': 'gold'},
            {'n': 1, 'words': 'مرة تانية', 'band': 'top', 'lettering': 'gold'}]}}
        (folder / 'handed').mkdir()
        (folder / 'handed' / 'clip-1-scene.png').write_bytes(b'\x89PNG\r\n\x1a\n a scene')
        (folder / 'handed' / 'clip-3-scene.jpg').write_bytes(b'\xff\xd8\xff a scene')
        dressed: list[tuple[str, str, str]] = []

        def dress(scene, target, words, **_):
            dressed.append((Path(scene).name, Path(target).name, words.text))
            Path(target).write_bytes(b'\xff\xd8\xff a thumbnail')

        with mock.patch.object(kind.thumb, 'dress', dress):
            result = clips.do(work)
        self.assertEqual(dressed, [('clip-1-scene.png', 'clip-1-thumb.jpg', 'هياخد خطوة؟')])
        self.assertEqual([clip['thumb'] for clip in result['clips']], ['clip-1-thumb.jpg', None, None])

    def test_a_words_stage_asked_to_lend_leaves_each_clips_sound_and_lines_for_its_workflow_to_read(self):
        # the workflow's model hears a clip before it is rendered (ADR-166): its sound, and its lines with their own
        # times to name a moment by. A sound that cannot be lent costs its clip a hook line and nothing else.
        steps = Steps(count=3)
        clips, run, folder, work = self.start(steps)
        heard: list[tuple[str, str]] = []

        def lend(sound, out, intervals, **_):
            heard.append((Path(sound).name, Path(out).name))
            if clip_number(Path(sound)) == 2:
                raise Failed('tool-failed')
            Path(out).write_bytes(b'RIFF')

        run.handed = {'words': {'lend': True}}
        with mock.patch.object(kind.render, 'heard', lend):
            result = clips.do(work)
        self.assertEqual(sorted(heard), [('src.mkv', f'clip-{n}-sound.ogg') for n in (1, 2, 3)])
        # and every clip that passed its check lends its painter the poster's moment (ADR-167): made again from its
        # section at the moment the clip shows then, with no captions and no hook line burned in
        self.assertEqual(sorted(path.name for path in (folder / 'lent').iterdir()),
                         ['clip-1-frame.jpg', 'clip-1-sound.ogg', 'clip-1-words.json', 'clip-2-frame.jpg', 'clip-3-frame.jpg',
                          'clip-3-sound.ogg', 'clip-3-words.json'])
        self.assertEqual(steps.stills, {n: ('src.mkv', 7.0, 1.0, None) for n in (1, 2, 3)})
        self.assertEqual(json.loads((folder / 'lent' / 'clip-3-words.json').read_text(encoding='utf-8')), {
            'n': 3, 'seconds': 68.4, 'lines': [{'i': 1, 'from': 0.2, 'to': 2.6, 'text': 'كلمة كلمة كلمة'},
                                            {'i': 2, 'from': 2.6, 'to': 5.0, 'text': 'three plain words'}]})
        self.assertEqual([clip['n'] for clip in result['clips']], [1, 2, 3], 'the clip whose sound could not be lent is made all the same')

    def spell(self, steps: Steps, speller: Speller, given: dict | None = None, handed: dict | None = None):
        """A run handed the gateway for its captions' spelling, with every clip's sound cut as its name says."""
        clips, run, folder, work = self.start(steps, given, speller)
        run.handed = SPELL if handed is None else handed
        with mock.patch.object(kind.render, 'heard', lambda sound, out, intervals, **_: Path(out).write_bytes(Path(out).name.encode())):
            result = clips.do(work)
        return result, folder, json.loads((folder / 'clips.json').read_text(encoding='utf-8'))

    def test_captions_are_burned_with_the_spelling_that_was_put_right_at_the_times_they_were_heard(self):
        # `W-373`: the recogniser hears the word and misspells it. What comes back changes a line's letters and
        # nothing else: its time and its place on the picture stay the ones it was heard with
        steps, speller = Steps(count=2), Speller({1: spelt(1, [{'i': 1, 'text': 'كلمه تانيه كمان'}], 3, refused=1)})
        result, _, facts = self.spell(steps, speller)
        burned = steps.captions[1]
        self.assertIn('كلمه تانيه كمان', burned)
        self.assertNotIn('كلمة كلمة كلمة', burned)
        self.assertIn('three plain words', burned, 'the lines nothing was said about are the ones that were heard')
        self.assertIn(f'{kind.hook.ass_time(0.2)},{kind.hook.ass_time(2.6)},', burned)
        self.assertEqual(steps.captions[2], '[Script Info]', 'a clip nothing was changed in keeps the captions it was planned with')
        asked = speller.asked[1]
        self.assertEqual((asked['url'], asked['pass'], asked['shape'], asked['sound']),
                         ('https://app.example/api/engine-model', 'a-sealed-pass', 'spelling', b'clip-1-sound.ogg'))
        self.assertEqual(asked['said'], {'n': 1, 'seconds': 68.4, 'lines': [
            {'i': 1, 'from': 0.2, 'to': 2.6, 'text': 'كلمة كلمة كلمة'}, {'i': 2, 'from': 2.6, 'to': 5.0, 'text': 'three plain words'}]})
        self.assertEqual([fact['spelling'] for fact in facts], [{'corrected': 3, 'refused': 1}, {'corrected': 0, 'refused': 0}])
        self.assertNotIn('كلم', json.dumps([result, facts], ensure_ascii=False), 'the words live in the picture alone')

    def test_a_spelling_that_does_not_come_costs_its_clip_nothing(self):
        # an address that will not answer, a gateway older than the ask, and an answer about another clip
        steps = Steps(count=3)
        speller = Speller({1: Answer(0, b'', cause='refused', reached=False), 2: Answer(400, b'{"error":"shape"}'),
                           3: spelt(1, [{'i': 1, 'text': 'كلمه تانيه كمان'}], 1)})
        with mock.patch.object(asking, 'AGAIN_AFTER', (0,)):
            result, _, facts = self.spell(steps, speller)
        self.assertEqual([clip['n'] for clip in result['clips']], [1, 2, 3])
        self.assertEqual(set(steps.captions.values()), {'[Script Info]'})
        self.assertEqual([fact['spelling'] for fact in facts], [None, None, None])

    def test_a_story_has_its_captions_put_right_too(self):
        steps, speller = Steps(count=1), Speller({1: spelt(1, [{'i': 1, 'text': 'كلمه تانيه كمان'}], 3)})
        with mock.patch.object(kind.pick, 'pick_highlights', lambda *a, count, **k: stories(count)):
            self.spell(steps, speller, given={'link': LINK, 'format': 'stories', 'style': 'highlights', 'count': 1})
        self.assertIn('كلمه تانيه كمان', steps.captions[1])

    def test_a_sound_that_was_lent_is_the_sound_the_spelling_is_asked_from(self):
        # cut once for both: the hook line's writer and the spelling hear the same clip
        steps, speller = Steps(count=1), Speller()
        _, folder, _ = self.spell(steps, speller, given={'link': LINK, 'count': 1}, handed={'words': {'lend': True, **SPELL['words']}})
        self.assertEqual(speller.asked[1]['sound'], (folder / 'lent' / 'clip-1-sound.ogg').read_bytes())

    def test_a_clip_whose_sound_cannot_be_cut_is_burned_as_it_was_heard(self):
        steps, speller = Steps(count=1), Speller()
        clips, run, folder, work = self.start(steps, {'link': LINK, 'count': 1}, speller)
        run.handed = SPELL
        with mock.patch.object(kind.render, 'heard', side_effect=Failed('tool-failed')):
            result = clips.do(work)
        self.assertEqual(([clip['n'] for clip in result['clips']], speller.asked, steps.captions[1]), ([1], {}, '[Script Info]'))

    def test_a_run_whose_words_stage_was_asked_plainly_lends_nothing(self):
        clips, run, folder, work = self.start(Steps(count=1), given={'link': LINK, 'count': 1})
        with mock.patch.object(kind.render, 'heard', side_effect=AssertionError('no sound is cut for a run that lends none')):
            clips.do(work)
        self.assertFalse((folder / 'lent').exists())

    def test_a_render_handed_hook_lines_draws_each_on_its_own_clip_in_that_clips_one_encode(self):
        steps = Steps(count=3)
        clips, run, folder, work = self.start(steps)
        run.handed = {'render': {'lines': [
            {'n': 1, 'hook': 'three words here', 'destination': 'Watch full episode'},
            {'n': 2, 'hook': '', 'destination': 'الحلقة كاملة بالقناة'},  # the plain line: the room's words alone
            {'n': 3, 'hook': 7, 'destination': 'Watch full episode'},  # not a line: its clip is made without one
            {'n': 9, 'hook': 'for a clip this run never made', 'destination': ''},
        ]}}
        result = clips.do(work)
        self.assertIn('three words here', steps.hooks[1])
        self.assertIn('Watch full episode', steps.hooks[1])
        self.assertIn('الحلقة كاملة بالقناة', steps.hooks[2])
        self.assertIsNone(steps.hooks[3])
        self.assertIn(f',{kind.hook.ass_time(68.4)},', steps.hooks[1], 'drawn for the whole of its own clip')
        self.assertEqual([clip['hook'] for clip in result['clips']], [True, True, False])
        facts = json.loads((folder / 'clips.json').read_text(encoding='utf-8'))
        self.assertEqual([fact['hook'] for fact in facts], ['drawn', 'drawn', 'unread'])
        self.assertNotIn('three words here', json.dumps([result, facts]), 'the words live in the picture alone')

    def test_a_render_handed_nothing_it_can_read_as_lines_makes_its_clips_as_it_always_did(self):
        for handed in ({}, {'lines': 'three words here'}, {'lines': ['three words here']}, {'lines': None}):
            with self.subTest(handed=handed):
                self.home = Path(tempfile.mkdtemp())
                self.addCleanup(lambda home=self.home: __import__('shutil').rmtree(home, ignore_errors=True))
                steps = Steps(count=1)
                clips, run, folder, work = self.start(steps, given={'link': LINK, 'count': 1})
                run.handed = {'render': handed}
                result = clips.do(work)
                self.assertEqual((steps.hooks, [clip['hook'] for clip in result['clips']]), ({1: None}, [False]))

    def test_a_video_youtube_would_not_answer_is_read_again_when_its_workflow_asks_for_the_next_try(self):
        clips, run, folder, _ = self.start(Steps(count=1), given={'link': LINK, 'count': 1})
        answered, refusals = kind.youtube.fetch_facts, [Failed(kind.youtube.ASKED_TO_SIGN_IN)]

        def facts(video, scratch, proxy, **kw):
            if refusals:
                raise refusals.pop()
            return answered(video, scratch, proxy, **kw)

        run.stepped, run.steps, run.last_try = True, Gates(run.plan.names()), False
        run.steps.ask('fetch-info')
        asked: list[tuple[str, str, int]] = []

        def again(step, word, attempt):
            asked.append((step, word, attempt))
            run.steps.ask(step, attempt + 1)  # the workflow asks for the next try,
            for name in run.plan.names()[1:]:
                run.steps.ask(name)  # and for every stage after it: the run flows through its gates

        work = Work(run, folder, self.home, lambda: None, lambda step, found: None, again)
        with mock.patch.object(kind.youtube, 'fetch_facts', facts):
            result = clips.do(work)
        self.assertEqual(asked, [('fetch-info', 'youtube-asked-sign-in', 1)])
        self.assertEqual([clip['n'] for clip in result['clips']], [1])

    def test_a_run_told_how_long_its_clips_last_at_least_picks_them_so_and_is_planned_for_their_length(self):
        picked: list[dict] = []
        long = SimpleNamespace(start=6.0, end=206.0, intervals=[], ass='[Script Info]', output_length=195.0, tightened_seconds=5.0)
        told = {'link': LINK, 'count': 1, 'seconds': 180}
        clips, run, folder, work = self.start(Steps(count=1), given=told)
        with mock.patch.object(kind.pick, 'pick', lambda *a, **k: picked.append(k) or moments(1)), \
                mock.patch.object(kind.timeline, 'plan_timeline', lambda *a: long):
            result = clips.do(work)
        # a little over what was asked, so the clip is still that long once it opens and closes on a word; and at
        # most half as long again, as a clip of a minute is chosen up to a minute and a half
        self.assertEqual((picked[0]['shortest'], picked[0]['longest'], result['clips'][0]['seconds']), (182.0, 270.0, 195.0))
        render = lambda stages: next(stage.expected for stage in stages if stage.id == 'render')  # noqa: E731
        untold = {'link': LINK, 'count': 1}
        self.assertEqual(render(clips.plan(told, {})), render(clips.plan(untold, {})) * 225 / kind.MEASURED_CLIP_SECONDS,
                         'planned for clips halfway between the shortest and the longest it may make')
        clips, run, folder, work = self._again(Steps(count=1), given=untold)
        with mock.patch.object(kind.pick, 'pick', lambda *a, **k: picked.append(k) or moments(1)):
            clips.do(work)
        self.assertEqual((picked[1]['shortest'], picked[1]['longest']), (60.0, 90.0), 'untold, the moments it always chose')

    def test_a_clip_tightening_would_leave_shorter_than_asked_keeps_its_pauses_and_one_still_shorter_is_dropped(self):
        lengths = {False: 176.5, True: 183.1}  # with its long pauses tightened, and with every pause as it was said
        plans: list[bool] = []

        def plan(facts, words, silences, edit):
            kept = edit.get('longest_pause') == math.inf
            plans.append(kept)
            return SimpleNamespace(start=6.0, end=189.1, intervals=[], ass='[Script Info]', output_length=lengths[kept],
                                   tightened_seconds=0.0 if kept else 6.6)

        told = {'link': LINK, 'count': 1, 'seconds': 180}
        clips, run, folder, work = self.start(Steps(count=1), given=told)
        with mock.patch.object(kind.timeline, 'plan_timeline', plan):
            result = clips.do(work)
        self.assertEqual((plans, result['clips'][0]['seconds']), ([False, True], 183.1))
        lengths[True] = 179.2  # under what was asked even so: no clip shorter than asked is ever made
        clips, run, folder, work = self._again(Steps(count=1), given=told)
        with mock.patch.object(kind.timeline, 'plan_timeline', plan), self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual((failed.exception.code, run.plan.stopped_in()), ('too-short', 'words'))
        plans.clear()  # untold, a clip is tightened as it always was, whatever length that leaves it
        clips, run, folder, work = self._again(Steps(count=1), given={'link': LINK, 'count': 1})
        with mock.patch.object(kind.timeline, 'plan_timeline', plan):
            clips.do(work)
        self.assertEqual(plans, [False])

    def test_a_length_this_service_does_not_make_fails_the_run_before_youtube_is_asked(self):
        for wrong in (29, 241, '180', True, [180, 240], float('nan')):
            asked: list[tuple] = []
            given = {'link': LINK, 'seconds': wrong}
            clips, run, folder, work = self._again(Steps(count=1), given=given)
            with mock.patch.object(kind.youtube, 'fetch_facts', lambda *a, **k: asked.append(a)), self.assertRaises(Failed) as failed:
                clips.do(work)
            self.assertEqual((failed.exception.code, asked), ('bad-length', []), repr(wrong))
            self.assertEqual([stage.expected for stage in clips.plan(given, {})], [stage.expected for stage in clips.plan({'link': LINK}, {})],
                             'a run is planned as it is taken, before what it asked is read: its plan is the plain one')

    def test_stories_keep_their_own_length_whatever_length_the_run_names(self):
        picked: list[dict] = []
        given = {'link': LINK, 'format': 'stories', 'count': 2, 'seconds': 180}
        clips, run, folder, work = self.start(Steps(count=2), given=given)
        with mock.patch.object(kind.pick, 'pick_highlights', lambda *a, **k: picked.append(k) or stories(2)):
            clips.do(work)
        self.assertEqual(picked, [{'count': 2}])

    def test_the_voices_of_a_run_are_waited_for_as_long_as_cleaning_them_all_may_take(self):
        # the cleaner cleans one sound at a time, so the last clip's voice comes back after every one before it: a
        # wait that is the same whatever was left would give up on the last voices of a run of long clips
        steps = Steps(count=2)
        clips, run, folder, work = self.start(steps, given={'link': LINK, 'count': 2})
        left: list[float] = []
        with mock.patch.object(kind.voice, 'wait_for', lambda seconds: left.append(seconds) or 777.0):
            clips.do(work)
        self.assertEqual((left, steps.cleaner.waits), ([160.0], [777.0, 777.0]), 'two sections of 80 s were left together')

    def test_the_poster_is_taken_where_its_choice_says_and_the_result_and_the_facts_say_where(self):
        steps = Steps(count=2)
        clips, run, folder, work = self.start(steps)
        taken: list[list[str]] = []
        chose: list[tuple[list[str], float]] = []
        real_run = kind.media.run

        def choose(frames, length, **_):
            chose.append(([frame.name for frame in frames], length))
            return kind.poster.Choice(12.5, 'best-face')

        def run_tool(args, **kw):
            if str(args[-1]).endswith('.jpg'):
                taken.append(args)
            return real_run(args, **kw)

        with mock.patch.object(kind.poster, 'choose', choose), mock.patch.object(kind.media, 'run', run_tool):
            result = clips.do(work)
        self.assertEqual([clip['poster_at'] for clip in result['clips']], [12.5, 12.5])
        self.assertEqual(chose, [([], 68.4), ([], 68.4)], 'chosen on the clip\'s frames, for its measured length')
        self.assertEqual([args[args.index('-ss') + 1] for args in taken], ['12.500', '12.500'])
        self.assertTrue(all(args[args.index('-i') + 1].endswith('.mp4') and 'preview' not in args[args.index('-i') + 1]
                            for args in taken), 'taken from the clip itself, not its small copy')
        frames = [kw['frames'] for _video, kw in steps.measured]
        self.assertEqual([path.name for path in frames], ['poster-frames', 'poster-frames'])
        self.assertFalse(any(path.exists() for path in frames), 'the frames go once the poster is chosen')
        facts = json.loads((folder / 'clips.json').read_text(encoding='utf-8'))
        self.assertEqual([fact['poster'] for fact in facts], [{'at': 12.5, 'why': 'best-face'}] * 2)

    def test_a_clip_that_fails_its_check_chooses_no_poster_and_leaves_no_frames(self):
        steps = Steps(count=2, checks={2: ['black-picture']})
        clips, run, folder, work = self.start(steps)
        chose: list[float] = []
        with mock.patch.object(kind.poster, 'choose', lambda frames, length, **_: chose.append(length) or kind.poster.Choice(3.0, 'best-face')):
            result = clips.do(work)
        self.assertEqual(result['dropped'], [{'n': 2, 'stage': 'inspect', 'why': 'black-picture'}])
        self.assertEqual(len(chose), 1, 'only the clip that passed had its poster chosen')
        self.assertFalse((folder / 'work').exists())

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

    def test_a_stories_run_chooses_its_moments_in_the_style_and_number_it_was_given(self):
        asked = []

        def passage(words, heatmap, duration, *, count):
            asked.append(count)
            return stories(count)
        clips, run, folder, work = self.start(Steps(count=4), given={'link': LINK, 'format': 'stories', 'style': 'passage', 'count': 4})
        with mock.patch.object(kind.pick, 'pick', lambda *a, **k: self.fail('a stories run picks no clip')), \
                mock.patch.object(kind.pick, 'pick_highlights', lambda *a, **k: self.fail('the passage was asked for')), \
                mock.patch.object(kind.pick, 'pick_passage', passage):
            result = clips.do(work)
        self.assertEqual(asked, [4])
        self.assertEqual((result['format'], len(result['clips'])), ('stories', 4))

    def test_a_story_count_outside_one_to_nine_makes_eight_in_highlights_unless_told(self):
        asked = []
        clips, run, folder, work = self.start(Steps(count=8), given={'link': LINK, 'format': 'stories', 'count': 12})
        with mock.patch.object(kind.pick, 'pick_highlights', lambda *a, count, **k: asked.append(count) or stories(count)):
            clips.do(work)
        self.assertEqual(asked, [8])

    def test_a_story_keeps_its_span_to_the_frame_and_every_pause(self):
        edits = []

        def plan_timeline(facts, words, silences, edit):
            edits.append(edit)
            return SimpleNamespace(start=6.0, end=36.0, intervals=[], ass='[Script Info]', output_length=30.0, tightened_seconds=0.0)
        clips, run, folder, work = self.start(Steps(count=2), given={'link': LINK, 'format': 'stories', 'count': 2})
        with mock.patch.object(kind.pick, 'pick_highlights', lambda *a, count, **k: stories(count)), \
                mock.patch.object(kind.timeline, 'plan_timeline', plan_timeline):
            clips.do(work)
        self.assertEqual(len(edits), 2)
        for edit in edits:
            start, end = edit['span']
            self.assertAlmostEqual(end - start, 30.0, places=3)
            self.assertEqual(edit['longest_pause'], math.inf)

    def test_a_clips_run_keeps_its_edit_and_says_it_made_clips(self):
        edits = []
        clips, run, folder, work = self.start(Steps(count=1))
        with mock.patch.object(kind.timeline, 'plan_timeline', lambda facts, words, silences, edit: edits.append(edit) or SimpleNamespace(
                start=6.0, end=76.0, intervals=[], ass='[Script Info]', output_length=68.4, tightened_seconds=1.6)):
            result = clips.do(work)
        self.assertEqual(edits, [{}])
        self.assertEqual(result['format'], 'clips')

    def test_a_format_this_server_does_not_make_fails_at_the_first_stage(self):
        clips, run, folder, work = self.start(Steps(), given={'link': LINK, 'format': 'reels'})
        with self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual(failed.exception.code, 'bad-format')
        self.assertEqual(run.plan.stopped_in(), 'fetch-info')

    def test_a_story_style_this_server_does_not_make_fails_too(self):
        clips, run, folder, work = self.start(Steps(), given={'link': LINK, 'format': 'stories', 'style': 'random'})
        with self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual(failed.exception.code, 'bad-format')

    def test_a_stories_plan_expects_eight_stories_each_shorter_than_a_clip(self):
        clips = kind.Clips('http://203.0.113.7:12323')
        eight = {s.id: s.expected for s in clips.plan({'link': LINK, 'format': 'stories'}, {})}
        three = {s.id: s.expected for s in clips.plan({'link': LINK}, {})}
        self.assertGreater(eight['render'], three['render'])
        self.assertLess(eight['render'], 8 / 3 * three['render'])


if __name__ == '__main__':
    unittest.main()

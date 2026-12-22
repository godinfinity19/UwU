"""YouTube through yt-dlp, with yt-dlp faked so nothing goes on the network: the id taken from a pasted link and
nothing else of the link passed on; the facts and a section fetched through the bought address only, each
failure a plain word; the words built as the prototype built them; and the real call's log, time limit and
missing tool, with a stand-in program."""
from __future__ import annotations

import copy
import json
import os
import shlex
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from typing import Callable
from unittest import mock

from uwu_media.clips import guard, youtube
from uwu_media.runs import Failed

VIDEO = 'Ab3_dE-6hJk'
WATCH = f'https://www.youtube.com/watch?v={VIDEO}'
PROXY = 'http://192.0.2.10:8081'
CA_FILE = '/opt/venv/lib/python3.12/site-packages/certifi/cacert.pem'
"""Where certifi keeps its bundle inside the image. A section's tests hand this one over, whether or not this machine's
Python has certifi."""

# A json3 track as YouTube writes its automatic captions: a window event with no words, words with offsets
# inside their event, an event out of order, a line break alone, and an empty piece.
CAPTIONS = {'wireMagic': 'pb3', 'events': [
    {'tStartMs': 0, 'dDurationMs': 600000, 'id': 1, 'wpWinPosId': 1, 'wsWinStyleId': 1},
    {'tStartMs': 1000, 'dDurationMs': 4000, 'wWinId': 1, 'segs': [
        {'utf8': 'السلام', 'acAsrConf': 0}, {'utf8': ' عليكم', 'tOffsetMs': 400, 'acAsrConf': 0},
        {'utf8': ' يا', 'tOffsetMs': 1500, 'acAsrConf': 0}]},
    {'tStartMs': 6000, 'dDurationMs': 2000, 'wWinId': 1, 'segs': [{'utf8': 'أهلا', 'acAsrConf': 0}]},
    {'tStartMs': 2900, 'dDurationMs': 100, 'wWinId': 1, 'aAppend': 1, 'segs': [{'utf8': '\n'}]},
    {'tStartMs': 4000, 'dDurationMs': 3000, 'wWinId': 1, 'segs': [{'utf8': ' '}, {'utf8': 'جماعة', 'tOffsetMs': 200}]},
]}
WORDS = [
    {'t0': 1.0, 't1': 1.4, 'w': 'السلام'},  # ends where the next word begins
    {'t0': 1.4, 't1': 2.1, 'w': 'عليكم'},  # ends 0.7 s after its start, before the next word
    {'t0': 2.5, 't1': 3.2, 'w': 'يا'},
    {'t0': 4.2, 't1': 4.9, 'w': 'جماعة'},
    {'t0': 6.0, 't1': 6.7, 'w': 'أهلا'},
]
OTHER_CAPTIONS = {'events': [{'tStartMs': 1000, 'segs': [{'utf8': 'ترجمة'}]}]}
NO_WORDS = {'events': [{'tStartMs': 0, 'segs': [{'utf8': '\n'}]}, {'tStartMs': 10}]}


def info(**changes: object) -> dict:
    """The parts of yt-dlp's info JSON that are read, for a ten-minute video, with `changes` laid over them."""
    facts = {
        'id': VIDEO, 'title': 'حلقة للتجربة', 'duration': 600, 'is_live': False, 'live_status': 'not_live',
        'heatmap': [{'start_time': 6.0, 'end_time': 12.0, 'value': 0.4}, {'start_time': 0.0, 'end_time': 6.0, 'value': 1.0},
                    {'start_time': 12.0, 'end_time': 12.0, 'value': 0.9}, {'start_time': 'x', 'end_time': 18.0, 'value': 0.1}],
        'chapters': [{'start_time': 300.0, 'end_time': 600.0, 'title': 'النهاية'}, {'start_time': 0.0, 'end_time': 300.0, 'title': 'البداية'}],
        'formats': [
            {'format_id': 'sb0', 'vcodec': 'none', 'acodec': 'none', 'height': 4320},  # a storyboard: no picture
            {'format_id': '140', 'vcodec': 'none', 'acodec': 'mp4a.40.2', 'height': None},
            {'format_id': '18', 'vcodec': 'avc1.42001E', 'height': 360},
            {'format_id': '313', 'vcodec': 'vp9', 'height': 2160},
            {'format_id': '137', 'vcodec': 'avc1.640028', 'height': 1080},
        ],
    }
    return {**facts, **changes}


class FakeYtDlp:
    """Stands in for yt-dlp: notes each call and writes what yt-dlp would have written where its -o says.

    `info` and each of `captions` are JSON to write, or text to write as it is; `section` is the bytes of a
    section's file, None for no file; `says` is what it writes to the folder's log, as yt-dlp's own words."""

    def __init__(self, *, code: int = 0, info: object = None, captions: dict[str, object] | None = None,
                 section: bytes | None = b'\x1aE\xdf\xa3 a section', says: str = '') -> None:
        self.code, self.info, self.captions, self.section, self.says = code, info, captions or {}, section, says
        self.calls: list[dict] = []

    def __call__(self, args: list[str], *, env: dict[str, str], folder: Path, timeout: float) -> int:
        self.calls.append({'args': list(args), 'env': dict(env), 'folder': folder, 'timeout': timeout})
        if self.says:
            with open(folder / youtube.LOG_NAME, 'a', encoding='utf-8') as log:
                log.write(self.says + '\n')
        out = Path(args[args.index('-o') + 1].replace('%%', '%'))
        if '--skip-download' in args:
            if self.info is not None:
                self._write(Path(f'{out}.info.json'), self.info)
            for language, track in self.captions.items():
                self._write(Path(f'{out}.{language}.json3'), track)
        elif self.section is not None:
            out.write_bytes(self.section)
        return self.code

    @staticmethod
    def _write(path: Path, content: object) -> None:
        path.write_text(content if isinstance(content, str) else json.dumps(content, ensure_ascii=False), encoding='utf-8')


class FolderTest(unittest.TestCase):
    def setUp(self) -> None:
        made = tempfile.TemporaryDirectory()
        self.addCleanup(made.cleanup)
        self.folder = Path(made.name)

    def failure(self, call: Callable[[], object]) -> str:
        with self.assertRaises(Failed) as caught:
            call()
        return caught.exception.code


class VideoIdTest(unittest.TestCase):
    ACCEPTED = [
        f'https://www.youtube.com/watch?v={VIDEO}',
        f'https://youtube.com/watch?v={VIDEO}&list=PLx1y2&index=3&t=42s',
        f'http://m.youtube.com/watch?feature=share&v={VIDEO}',
        f'www.youtube.com/watch?v={VIDEO}',
        f'youtube.com/watch?v={VIDEO}#t=10',
        f'youtube.com/watch?v={VIDEO}&next=https://example.com/',
        f'https://www.youtube.com/shorts/{VIDEO}?feature=share',
        f'youtube.com/shorts/{VIDEO}/',
        f'https://www.youtube.com/live/{VIDEO}?si=AbCdEf',
        f'https://m.youtube.com/live/{VIDEO}',
        f'https://youtu.be/{VIDEO}?si=AbCdEf&t=5',
        f'youtu.be/{VIDEO}',
        f'https://www.youtu.be/{VIDEO}',
        f'  HTTPS://WWW.YouTube.com/watch?v={VIDEO}  \n',
    ]
    REFUSED = [
        'https://vimeo.com/123456789',
        f'https://www.youtube.com.example.net/watch?v={VIDEO}',
        f'https://example.net/watch?v={VIDEO}',
        f'https://example.net/?u=https://youtu.be/{VIDEO}',
        'https://www.youtube.com/playlist?list=PLx1y2',
        'https://www.youtube.com/watch?list=PLx1y2&index=3',
        f'https://youtu.be/{VIDEO[:10]}',
        f'https://www.youtube.com/watch?v={VIDEO[:10]}',
        f'https://www.youtube.com/watch?v={VIDEO}X',
        'https://www.youtube.com/watch?v=Ab3_dE-6h!k',
        f'https://www.youtube.com/watch?v={VIDEO}&v=Zz9_yY-8xWv',
        f'https://www.youtube.com/embed/{VIDEO}',
        f'https://www.youtube.com/shorts/{VIDEO}/more',
        f'https://user@www.youtube.com/watch?v={VIDEO}',
        f'https://www.youtube.com:8443/watch?v={VIDEO}',
        'javascript:alert(1)',
        f'javascript://www.youtube.com/watch?v={VIDEO}',
        f'ftp://www.youtube.com/watch?v={VIDEO}',
        '',
        '   ',
        'https://youtu.be/' + 'a' * 3000,
    ]

    def test_every_accepted_form_gives_the_id(self) -> None:
        for link in self.ACCEPTED:
            self.assertEqual(youtube.video_id(link), VIDEO, link)

    def test_anything_else_is_a_bad_link(self) -> None:
        for link in [*self.REFUSED, None, 42]:
            with self.assertRaises(Failed, msg=repr(link)) as caught:
                youtube.video_id(link)  # type: ignore[arg-type]
            self.assertEqual(caught.exception.code, 'bad-link')


class FetchFactsTest(FolderTest):
    def test_one_call_gives_the_length_the_curve_the_chapters_the_tallest_picture_and_the_words(self) -> None:
        fake = FakeYtDlp(info=info(), captions={'ar-orig': CAPTIONS})
        facts = youtube.fetch_facts(VIDEO, self.folder, PROXY, run=fake)
        self.assertEqual(len(fake.calls), 1)
        self.assertEqual(facts.duration, 600.0)
        self.assertEqual(facts.heatmap, [(0.0, 6.0, 1.0), (6.0, 12.0, 0.4)])  # in order; a point that is none left out
        self.assertEqual(facts.chapters, [(0.0, 300.0, 'البداية'), (300.0, 600.0, 'النهاية')])
        self.assertEqual(facts.height, 2160)
        self.assertEqual(facts.words, WORDS)

    def test_the_call_carries_the_proxy_and_the_id_and_nothing_else_of_the_link(self) -> None:
        link = f'https://www.youtube.com/watch?v={VIDEO}&list=PLsecret&t=42s&si=share'
        fake = FakeYtDlp(info=info(), captions={'ar-orig': CAPTIONS})
        youtube.fetch_facts(youtube.video_id(link), self.folder, PROXY, run=fake)
        args = fake.calls[0]['args']
        self.assertEqual(args[0], 'yt-dlp')
        self.assertEqual(args[args.index('--proxy') + 1], PROXY)
        for flag in ('--skip-download', '--write-info-json', '--write-auto-subs', '--no-playlist', '--no-cache-dir',
                     '--quiet', '--no-warnings', '--no-progress', '--ignore-config', '--ignore-errors'):
            self.assertIn(flag, args)
        self.assertEqual(args[args.index('--sub-langs') + 1], 'ar-orig,ar')
        self.assertEqual(args[args.index('--sub-format') + 1], 'json3')
        self.assertEqual(Path(args[args.index('-o') + 1]), self.folder / 'meta')
        self.assertEqual(args[args.index('--use-extractors') + 1], 'default,-.*youtube.*', 'no YouTube extractor (ADR-173)')
        self.assertEqual([arg for arg in args if guard.is_youtube_address(arg)], [WATCH])
        self.assertFalse([arg for arg in args if 'PLsecret' in arg or 't=42s' in arg or 'si=' in arg])
        self.assertGreater(fake.calls[0]['timeout'], 0)

    def test_yt_dlp_keeps_its_home_and_caches_in_the_folder_and_inherits_no_proxy_setting(self) -> None:
        fake = FakeYtDlp(info=info(), captions={'ar-orig': CAPTIONS})
        with mock.patch.dict(os.environ, {'no_proxy': '*', 'HTTPS_PROXY': 'http://198.51.100.7:3128'}):
            youtube.fetch_facts(VIDEO, self.folder, PROXY, run=fake)
        call = fake.calls[0]
        self.assertEqual(call['folder'], self.folder)
        for name in ('HOME', 'XDG_CACHE_HOME', 'DENO_DIR', 'TMPDIR'):
            self.assertTrue(Path(call['env'][name]).is_relative_to(self.folder), name)
            self.assertTrue(Path(call['env'][name]).is_dir(), name)
        self.assertEqual(call['env'].get('PATH'), os.environ.get('PATH'))
        self.assertFalse({name.lower() for name in call['env']} & {'no_proxy', 'https_proxy', 'http_proxy', 'all_proxy'})

    def test_without_a_bought_address_nothing_is_fetched(self) -> None:
        fake = FakeYtDlp(info=info(), captions={'ar-orig': CAPTIONS})
        for proxy in ('', '   ', None):
            self.assertEqual(self.failure(lambda: youtube.fetch_facts(VIDEO, self.folder, proxy, run=fake)), 'no-egress')
        self.assertEqual(fake.calls, [])

    def test_an_id_that_is_not_one_is_refused_before_any_call(self) -> None:
        fake = FakeYtDlp(info=info(), captions={'ar-orig': CAPTIONS})
        for wrong in (VIDEO[:10], f'{VIDEO}&list=PLx', WATCH):
            self.assertEqual(self.failure(lambda: youtube.fetch_facts(wrong, self.folder, PROXY, run=fake)), 'bad-link')
        self.assertEqual(fake.calls, [])

    def test_a_failed_call_or_no_facts_is_an_unavailable_video(self) -> None:
        for fake in (FakeYtDlp(code=1, info=info(), captions={'ar-orig': CAPTIONS}),  # facts of a failed call are not trusted
                     FakeYtDlp(info=None, captions={'ar-orig': CAPTIONS}),
                     FakeYtDlp(info='{"duration": ', captions={'ar-orig': CAPTIONS}),
                     FakeYtDlp(info=[600], captions={'ar-orig': CAPTIONS}),
                     FakeYtDlp(info=info(duration=None), captions={'ar-orig': CAPTIONS})):
            self.assertEqual(self.failure(lambda: youtube.fetch_facts(VIDEO, self.folder, PROXY, run=fake)), 'video-unavailable')

    def test_a_video_youtube_would_not_answer_without_a_sign_in_is_told_apart_from_one_that_is_not_there(self) -> None:
        # customer zero, 2026-12-15: the same public video was refused at 03:27, read at 03:55 and refused again at
        # 04:08, each time in these words (ISSUES INF-39). It may pass by itself; a video that is not there never does
        asked = 'ERROR: [youtube] Ab3_dE-6hJk: Sign in to confirm you’re not a bot. This helps protect our community.'
        for said in (asked, asked.replace('’', "'")):
            refused = FakeYtDlp(code=1, says=said)
            self.assertEqual(self.failure(lambda: youtube.fetch_facts(VIDEO, self.folder, PROXY, run=refused)), 'youtube-asked-sign-in')
        self.assertIn(youtube.ASKED_TO_SIGN_IN, youtube.MAY_PASS)
        # what an earlier call said stays in the folder's log: a later failure is read from its own words alone
        for other in ("ERROR: [youtube] Ab3_dE-6hJk: Private video. Sign in if you've been granted access to this video",
                      'ERROR: [youtube] Ab3_dE-6hJk: Sign in to confirm your age. This video may be inappropriate for some users.', ''):
            gone = FakeYtDlp(code=1, says=other)
            self.assertEqual(self.failure(lambda: youtube.fetch_facts(VIDEO, self.folder, PROXY, run=gone)), 'video-unavailable', other)
        # and a call that worked is never failed for what it said on its way
        worked = FakeYtDlp(info=info(), captions={'ar-orig': CAPTIONS}, says=asked)
        self.assertEqual(youtube.fetch_facts(VIDEO, self.folder, PROXY, run=worked).duration, 600.0)

    def test_a_broadcast_on_air_announced_or_not_yet_a_video_is_live(self) -> None:
        for changes in ({'is_live': True}, {'live_status': 'is_live'}, {'live_status': 'is_upcoming'},
                        {'live_status': 'post_live', 'duration': None}):
            fake = FakeYtDlp(info=info(**changes), captions={'ar-orig': CAPTIONS})
            self.assertEqual(self.failure(lambda: youtube.fetch_facts(VIDEO, self.folder, PROXY, run=fake)), 'live-video')
        ended = FakeYtDlp(info=info(live_status='was_live'), captions={'ar-orig': CAPTIONS})
        self.assertEqual(youtube.fetch_facts(VIDEO, self.folder, PROXY, run=ended).duration, 600.0)

    def test_under_three_minutes_is_too_short(self) -> None:
        short = FakeYtDlp(info=info(duration=179.9), captions={'ar-orig': CAPTIONS})
        self.assertEqual(self.failure(lambda: youtube.fetch_facts(VIDEO, self.folder, PROXY, run=short)), 'too-short')
        enough = FakeYtDlp(info=info(duration=180), captions={'ar-orig': CAPTIONS})
        self.assertEqual(youtube.fetch_facts(VIDEO, self.folder, PROXY, run=enough).duration, 180.0)

    def test_no_arabic_words_is_no_captions(self) -> None:
        for captions in ({}, {'ar-orig': NO_WORDS}, {'ar-orig': '{"events": ['}, {'ar-orig': NO_WORDS, 'ar': '[]'}):
            fake = FakeYtDlp(info=info(), captions=captions)
            self.assertEqual(self.failure(lambda: youtube.fetch_facts(VIDEO, self.folder, PROXY, run=fake)), 'no-captions')

    def test_the_original_recognition_comes_first_and_the_arabic_track_is_the_fallback(self) -> None:
        both = FakeYtDlp(info=info(), captions={'ar-orig': CAPTIONS, 'ar': OTHER_CAPTIONS})
        self.assertEqual(youtube.fetch_facts(VIDEO, self.folder, PROXY, run=both).words, WORDS)
        only_ar = FakeYtDlp(info=info(), captions={'ar': OTHER_CAPTIONS})
        self.assertEqual(youtube.fetch_facts(VIDEO, self.folder, PROXY, run=only_ar).words, [{'t0': 1.0, 't1': 1.7, 'w': 'ترجمة'}])

    def test_a_file_left_by_an_earlier_call_is_never_read(self) -> None:
        (self.folder / 'meta.info.json').write_text(json.dumps(info()), encoding='utf-8')
        (self.folder / 'meta.ar-orig.json3').write_text(json.dumps(CAPTIONS), encoding='utf-8')
        silent = FakeYtDlp(info=None, captions={})
        self.assertEqual(self.failure(lambda: youtube.fetch_facts(VIDEO, self.folder, PROXY, run=silent)), 'video-unavailable')
        no_captions = FakeYtDlp(info=info(), captions={})
        (self.folder / 'meta.ar.json3').write_text(json.dumps(CAPTIONS), encoding='utf-8')
        self.assertEqual(self.failure(lambda: youtube.fetch_facts(VIDEO, self.folder, PROXY, run=no_captions)), 'no-captions')

    def test_a_video_without_a_curve_or_chapters_has_none(self) -> None:
        fake = FakeYtDlp(info=info(heatmap=None, chapters=None, formats=None), captions={'ar-orig': CAPTIONS})
        facts = youtube.fetch_facts(VIDEO, self.folder, PROXY, run=fake)
        self.assertEqual((facts.heatmap, facts.chapters, facts.height), ([], [], 0))

    def test_the_sections_are_handed_the_facts_without_the_address_of_the_videos_page(self) -> None:
        # yt-dlp asks for `webpage_url` again when a download from the facts fails: a second page request in the run
        page = {'webpage_url': WATCH, 'original_url': f'https://youtu.be/{VIDEO}?si=share'}
        fake = FakeYtDlp(info=info(**page), captions={'ar-orig': CAPTIONS})
        youtube.fetch_facts(VIDEO, self.folder, PROXY, run=fake)
        handed = youtube.facts_file(self.folder)
        self.assertEqual(handed.parent, self.folder, 'written beside what yt-dlp wrote')
        self.assertEqual(json.loads(handed.read_text(encoding='utf-8')), info(), 'every fact but the two addresses')
        self.assertEqual(json.loads((self.folder / 'meta.info.json').read_text(encoding='utf-8')), info(**page), 'what yt-dlp wrote is left as it was')
        self.assertEqual(len(fake.calls), 1)

    def test_facts_an_earlier_call_handed_to_the_sections_are_never_used(self) -> None:
        stale = youtube.facts_file(self.folder)
        stale.write_text(json.dumps(info()), encoding='utf-8')
        silent = FakeYtDlp(info=None, captions={})
        self.assertEqual(self.failure(lambda: youtube.fetch_facts(VIDEO, self.folder, PROXY, run=silent)), 'video-unavailable')
        self.assertFalse(stale.exists())

    def test_an_address_ffmpeg_would_pass_by_is_no_bought_address(self) -> None:
        # ffmpeg takes a proxy only when it begins exactly `http://`, and otherwise fetches from the server's own address
        fake = FakeYtDlp(info=info(), captions={'ar-orig': CAPTIONS})
        for proxy in ('HTTP://192.0.2.10:8081', 'Http://192.0.2.10:8081', 'https://192.0.2.10:8081',
                      'socks5://192.0.2.10:1080', '192.0.2.10:8081'):
            self.assertEqual(self.failure(lambda: youtube.fetch_facts(VIDEO, self.folder, proxy, run=fake)), 'no-egress', proxy)
            with mock.patch.dict(sys.modules, {'certifi': SimpleNamespace(where=lambda: CA_FILE)}):
                self.assertEqual(self.failure(lambda: youtube.fetch_section(VIDEO, 1.0, 9.0, self.folder / 'section.mkv', proxy, run=fake)),
                                 'no-egress', proxy)
        self.assertEqual(fake.calls, [])


class FetchSectionTest(FolderTest):
    def setUp(self) -> None:
        super().setUp()
        bundle = mock.patch.dict(sys.modules, {'certifi': SimpleNamespace(where=lambda: CA_FILE)})
        bundle.start()
        self.addCleanup(bundle.stop)

    def section_args(self) -> list[str]:
        fake = FakeYtDlp(section=b'the section')
        youtube.fetch_section(VIDEO, 30.0, 100.0, self.folder / 'section.mkv', PROXY, run=fake)
        return fake.calls[0]['args']

    def test_ffmpeg_checks_youtubes_certificate_against_the_bundle_the_image_carries(self) -> None:
        # ffmpeg, which yt-dlp fetches a section with, does not check a certificate unless it is told to
        args = self.section_args()
        key, _, given = args[args.index('--downloader-args') + 1].partition(':')
        self.assertEqual(key, 'ffmpeg_i', 'before each of its inputs: the picture and the sound')
        self.assertEqual(shlex.split(given), ['-tls_verify', '1', '-ca_file', CA_FILE])

    def test_a_bundle_in_a_folder_with_a_space_reaches_ffmpeg_whole(self) -> None:
        with mock.patch.dict(sys.modules, {'certifi': SimpleNamespace(where=lambda: '/opt/a venv/certifi/cacert.pem')}):
            args = self.section_args()
        given = args[args.index('--downloader-args') + 1].partition(':')[2]
        self.assertEqual(shlex.split(given)[-1], '/opt/a venv/certifi/cacert.pem')

    def test_without_the_bundle_no_section_is_fetched_unchecked(self) -> None:
        fake = FakeYtDlp(section=b'the section')
        with mock.patch.dict(sys.modules, {'certifi': None}):
            self.assertEqual(self.failure(lambda: youtube.fetch_section(VIDEO, 30.0, 100.0, self.folder / 'section.mkv', PROXY, run=fake)),
                             'yt-dlp-missing')
        self.assertEqual(fake.calls, [])

    def test_a_longer_section_is_given_longer_to_arrive(self) -> None:
        fake = FakeYtDlp(info=info(), captions={'ar-orig': CAPTIONS})
        with mock.patch.dict(sys.modules, {'certifi': SimpleNamespace(where=lambda: CA_FILE)}):
            for start, end in ((10.0, 100.0), (10.0, 280.0)):
                try:
                    youtube.fetch_section(VIDEO, start, end, self.folder / 'section.mkv', PROXY, run=fake)
                except Failed:
                    pass  # the stand-in leaves no file; what it was called with is what is read here
        self.assertEqual([call['timeout'] for call in fake.calls], [youtube.SECTION_TIMEOUT_SECONDS, 3 * youtube.SECTION_TIMEOUT_SECONDS])

    def test_the_section_keeps_the_videos_own_clock(self) -> None:
        # ffmpeg starts each stream at its own seek point before the asked start (YouTube's sound up to ten seconds
        # before it) and, left alone, restarts the clock there: the file then cannot say where the asked start fell
        args = self.section_args()
        given = [args[index + 1] for index, arg in enumerate(args) if arg == '--downloader-args']
        after = [arg.split(':', 1)[1].split() for arg in given if arg.startswith('ffmpeg_o:')]
        self.assertEqual(len(after), 1, 'yt-dlp keeps the last of two arguments for one place: they are given as one')
        self.assertIn('-copyts', after[0], 'among ffmpeg\'s output options, where yt-dlp puts what follows its inputs')
        self.assertEqual(len(given), 2, 'the certificate check before the inputs, the clock after them')

    def test_ffmpeg_says_why_a_section_failed(self) -> None:
        # yt-dlp's --quiet hands ffmpeg `-loglevel quiet`, and a refused section left only "ffmpeg exited with code
        # 8" in its log (dev run 88): 8 is the low byte of every one of ffmpeg's HTTP errors. A later -loglevel wins.
        args = self.section_args()
        given = [args[index + 1] for index, arg in enumerate(args) if arg == '--downloader-args']
        after = next(arg.split(':', 1)[1].split() for arg in given if arg.startswith('ffmpeg_o:'))
        self.assertEqual(after[after.index('-loglevel') + 1], 'error')

    def test_a_run_may_ask_for_a_shorter_picture_or_for_the_small_copy(self) -> None:
        shorter = 'bv*[height<=1440][dynamic_range=SDR]+ba/bv*[height<=1440]+ba/b'
        for picture, wanted in ((youtube.section_picture(1440), shorter), (youtube.SMALL_PICTURE, youtube.SMALL_PICTURE)):
            fake = FakeYtDlp(section=b'the section')
            youtube.fetch_section(VIDEO, 30.0, 100.0, self.folder / 'section.mkv', PROXY, run=fake, picture=picture)
            args = fake.calls[0]['args']
            self.assertEqual(args[args.index('-f') + 1], wanted)
            self.assertEqual(args.count('-f'), 1)
        self.assertNotIn('+ba', youtube.SMALL_PICTURE, 'the small copy is the picture alone')

    def test_a_picture_no_video_offers_is_the_callers_mistake(self) -> None:
        for odd in (0, 100, 4320, 2160.0, True, '2160'):
            with self.subTest(odd=odd), self.assertRaises(ValueError):
                youtube.section_picture(odd)

    def test_a_stretch_is_asked_at_the_best_quality_up_to_2160_lines_through_the_proxy(self) -> None:
        target = self.folder / 'clip-1' / 'section.mkv'
        fake = FakeYtDlp(section=b'the section')
        youtube.fetch_section(VIDEO, 12.3456, 80.0, target, PROXY, run=fake)
        self.assertEqual(target.read_bytes(), b'the section')
        call = fake.calls[0]
        args = call['args']
        self.assertEqual(args[args.index('--download-sections') + 1], '*12.346-80.000')
        # the standard picture first: yt-dlp by itself takes a high-dynamic-range one where a video has it, and a clip
        # cut from that with no tone mapping comes out grey; a video with no standard picture gets what there is
        self.assertEqual(args[args.index('-f') + 1], 'bv*[height<=2160][dynamic_range=SDR]+ba/bv*[height<=2160]+ba/b')
        self.assertEqual(args[args.index('--merge-output-format') + 1], 'mkv')
        for flag in ('--no-part', '--no-playlist', '--no-cache-dir', '--quiet', '--no-warnings', '--no-progress',
                     '--ignore-config', '--force-overwrites'):
            self.assertIn(flag, args)
        self.assertEqual(args[args.index('--proxy') + 1], PROXY)
        self.assertEqual(Path(args[args.index('-o') + 1]), target)
        self.assertEqual(args[args.index('--use-extractors') + 1], 'default,-.*youtube.*', 'no YouTube extractor (ADR-173)')
        self.assertEqual([arg for arg in args if guard.is_youtube_address(arg)], [WATCH])
        self.assertEqual(call['folder'], target.parent)
        self.assertTrue(Path(call['env']['DENO_DIR']).is_relative_to(target.parent))

    def test_with_the_facts_of_the_run_the_page_is_not_asked_for_again(self) -> None:
        target = self.folder / 'clip-1' / 'section.mkv'
        facts = youtube.facts_file(self.folder)
        facts.write_text('{"id": "abcdefghijk"}', encoding='utf-8')
        fake = FakeYtDlp(section=b'the section')
        youtube.fetch_section(VIDEO, 30.0, 100.0, target, PROXY, run=fake, facts=facts)
        args = fake.calls[0]['args']
        self.assertEqual(args[args.index('--load-info-json') + 1], str(facts))
        self.assertEqual([arg for arg in args if guard.is_youtube_address(arg)], [], 'the page is not asked for')
        self.assertEqual(args[args.index('--proxy') + 1], PROXY, 'the download itself still goes through the bought address')

    def test_without_those_facts_on_disk_the_page_is_asked_for(self) -> None:
        target = self.folder / 'section.mkv'
        fake = FakeYtDlp(section=b'the section')
        youtube.fetch_section(VIDEO, 30.0, 100.0, target, PROXY, run=fake, facts=self.folder / 'missing.info.json')
        args = fake.calls[0]['args']
        self.assertNotIn('--load-info-json', args)
        self.assertEqual([arg for arg in args if guard.is_youtube_address(arg)], [WATCH])

    def test_a_failed_call_or_a_missing_or_empty_file_is_a_failed_download(self) -> None:
        target = self.folder / 'section.mkv'
        for fake in (FakeYtDlp(code=1), FakeYtDlp(section=None), FakeYtDlp(section=b'')):
            self.assertEqual(self.failure(lambda: youtube.fetch_section(VIDEO, 30.0, 100.0, target, PROXY, run=fake)),
                             'download-failed')

    def test_a_file_left_by_an_earlier_attempt_is_never_taken(self) -> None:
        target = self.folder / 'section.mkv'
        target.write_bytes(b'half of an earlier download')
        silent = FakeYtDlp(section=None)
        self.assertEqual(self.failure(lambda: youtube.fetch_section(VIDEO, 30.0, 100.0, target, PROXY, run=silent)),
                         'download-failed')
        self.assertFalse(target.exists())

    def test_without_a_bought_address_or_with_a_bad_id_nothing_is_fetched(self) -> None:
        target, fake = self.folder / 'section.mkv', FakeYtDlp()
        self.assertEqual(self.failure(lambda: youtube.fetch_section(VIDEO, 30.0, 100.0, target, '', run=fake)), 'no-egress')
        self.assertEqual(self.failure(lambda: youtube.fetch_section(WATCH, 30.0, 100.0, target, PROXY, run=fake)), 'bad-link')
        self.assertEqual(fake.calls, [])

    def test_a_section_that_runs_backwards_or_is_not_mkv_is_refused_as_a_mistake(self) -> None:
        target, fake = self.folder / 'section.mkv', FakeYtDlp()
        for start, end, where in ((-1.0, 60.0, target), (60.0, 60.0, target), (90.0, 60.0, target),
                                  (float('nan'), 60.0, target), (0.0, 60.0, self.folder / 'section.mp4')):
            with self.assertRaises(ValueError):
                youtube.fetch_section(VIDEO, start, end, where, PROXY, run=fake)
        self.assertEqual(fake.calls, [])


class WordsInSectionTest(unittest.TestCase):
    def test_the_words_move_onto_the_sections_clock_and_are_marked_certain(self) -> None:
        self.assertEqual(youtube.words_in_section(WORDS, 1.234, 3.0), [
            {'t0': 0.166, 't1': 0.866, 'w': 'عليكم', 'p': 1.0},
            {'t0': 1.266, 't1': 1.966, 'w': 'يا', 'p': 1.0},
            {'t0': 2.966, 't1': 3.666, 'w': 'جماعة', 'p': 1.0},  # starts inside the section, ends past it
        ])

    def test_a_sections_last_word_ends_where_the_videos_next_word_begins(self) -> None:
        # the prototype, reading only the section's words, gave this word the whole 0.7 s: 1.0 to 1.7
        self.assertEqual(youtube.words_in_section(WORDS, 0.0, 1.2), [{'t0': 1.0, 't1': 1.4, 'w': 'السلام', 'p': 1.0}])

    def test_the_videos_words_are_left_as_they_were(self) -> None:
        words = copy.deepcopy(WORDS)
        youtube.words_in_section(words, 1.0, 10.0)
        self.assertEqual(words, WORDS)


class RunYtDlpTest(FolderTest):
    """The real call, with a small Python program standing in for yt-dlp."""

    def program(self, name: str, text: str) -> list[str]:
        path = self.folder / name
        path.write_text(text, encoding='utf-8')
        return [sys.executable, str(path)]

    def test_what_it_says_is_appended_to_the_folders_log_and_its_exit_code_answered(self) -> None:
        talk = self.program('talk.py', 'import sys\nprint("said out")\nprint("said wrong", file=sys.stderr)\nsys.exit(3)\n')
        for _ in range(2):
            self.assertEqual(youtube.run_ytdlp(talk, env=os.environ, folder=self.folder, timeout=60), 3)
        log = (self.folder / 'yt-dlp.log').read_text(encoding='utf-8')
        self.assertEqual((log.count('said out'), log.count('said wrong')), (2, 2))

    def test_a_program_that_is_not_there_is_yt_dlp_missing(self) -> None:
        missing = [str(self.folder / 'no-such-program')]
        self.assertEqual(self.failure(lambda: youtube.run_ytdlp(missing, env=os.environ, folder=self.folder, timeout=10)),
                         'yt-dlp-missing')

    def test_a_call_past_its_time_is_stopped_as_yt_dlp_timeout(self) -> None:
        wait = self.program('wait.py', 'import time\ntime.sleep(60)\n')
        began = time.monotonic()
        self.assertEqual(self.failure(lambda: youtube.run_ytdlp(wait, env=os.environ, folder=self.folder, timeout=1)),
                         'yt-dlp-timeout')
        self.assertLess(time.monotonic() - began, 30, 'it was stopped, not waited for')

    @unittest.skipUnless(hasattr(os, 'killpg') and Path('/proc').is_dir(), 'process groups as Linux keeps them')
    def test_what_the_call_started_is_stopped_with_it(self) -> None:
        self.program('wait.py', 'import time\ntime.sleep(60)\n')
        parent = self.program('parent.py', 'import subprocess, sys, time\nfrom pathlib import Path\n'
                                           'here = Path(__file__).parent\n'
                                           'child = subprocess.Popen([sys.executable, str(here / "wait.py")])\n'
                                           '(here / "child.pid").write_text(str(child.pid))\ntime.sleep(60)\n')
        self.assertEqual(self.failure(lambda: youtube.run_ytdlp(parent, env=os.environ, folder=self.folder, timeout=3)),
                         'yt-dlp-timeout')
        child = int((self.folder / 'child.pid').read_text(encoding='utf-8'))
        deadline = time.monotonic() + 10
        while not gone(child) and time.monotonic() < deadline:
            time.sleep(0.1)
        self.assertTrue(gone(child), 'the program the call started went on running')


def gone(pid: int) -> bool:
    """Whether a process has ended: no longer there, or a zombie its new parent has not yet noted."""
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    try:
        return 'zombie' in Path(f'/proc/{pid}/status').read_text(encoding='utf-8')
    except OSError:
        return True


if __name__ == '__main__':
    unittest.main()

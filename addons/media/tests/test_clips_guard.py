"""The locks that keep YouTube away from yt-dlp (ADR-173, plan section 5.7). YouTube is an official source: its
video comes from the channel's owner, never through yt-dlp. yt-dlp stays for other platforms.

1. No yt-dlp call whose arguments reach YouTube is started: the one door refuses it as 'youtube-official-only'.
2. yt-dlp is told to load none of its YouTube extractors, so a page that embeds a YouTube video cannot hand it on.
3. The media service resolves YouTube's entry hosts to nowhere (compose.yaml, extra_hosts).

Nothing here goes on the network: the door's program is replaced by a recorder, and the real yt-dlp, where this
machine has it, is given a proxy that refuses every connection."""
from __future__ import annotations

import json
import re
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from typing import Callable
from unittest import mock

from uwu_media.clips import guard, youtube
from uwu_media.kinds import clips as clips_kind
from uwu_media.progress import Plan
from uwu_media.runs import Failed, Run, Work

VIDEO = 'Ab3_dE-6hJk'
WATCH = f'https://www.youtube.com/watch?v={VIDEO}'
PROXY = 'http://192.0.2.10:8081'
REFUSED = 'youtube-official-only'
COMPOSE = Path(__file__).resolve().parents[1] / 'compose.yaml'

YOUTUBE_ADDRESSES = [
    WATCH,
    f'http://youtube.com/watch?v={VIDEO}',
    f'https://m.youtube.com/watch?v={VIDEO}',
    f'https://music.youtube.com/watch?v={VIDEO}',
    f'https://www.youtube.com/shorts/{VIDEO}',
    f'https://youtu.be/{VIDEO}',
    f'youtu.be/{VIDEO}',  # yt-dlp takes an address without its scheme
    f'www.youtube.com/watch?v={VIDEO}',
    f'HTTPS://WWW.YouTube.COM/watch?v={VIDEO}',
    f'https://www.youtube.com./watch?v={VIDEO}',  # the root's dot names the same host
    f'https://www.youtube-nocookie.com/embed/{VIDEO}',
    'https://rr3---sn-4g5e6nsz.googlevideo.com/videoplayback?expire=1&itag=18',
    'https://youtubei.googleapis.com/youtubei/v1/player',
    'ytsearch5:a channel by name',  # yt-dlp's own search of YouTube
    'ytsearchdate:a channel by name',
]
OTHER_ARGUMENTS = [
    'https://www.facebook.com/watch/?v=10150000000000000',
    'https://www.tiktok.com/@someone/video/7300000000000000000',
    f'https://example.net/?u=https://youtu.be/{VIDEO}',  # the host is example.net
    f'https://www.youtube.com.example.net/watch?v={VIDEO}',
    'https://notyoutube.com/watch',
    'yt-dlp', '--proxy', PROXY, '-f', 'bv*[height<=360]/bv*[height<=480]/wv*', '--download-sections', '*12.000-80.000',
    '--downloader-args', 'ffmpeg_i:-tls_verify 1 -ca_file /opt/venv/certifi/cacert.pem', '-o', '/tmp/a run/meta',
]


class FolderTest(unittest.TestCase):
    def setUp(self) -> None:
        made = tempfile.TemporaryDirectory()
        self.addCleanup(made.cleanup)
        self.folder = Path(made.name)

    def failure(self, call: Callable[[], object]) -> str:
        with self.assertRaises(Failed) as caught:
            call()
        return caught.exception.code

    def facts(self, info: object) -> Path:
        path = self.folder / 'meta.sections.json'
        path.write_text(info if isinstance(info, str) else json.dumps(info), encoding='utf-8')
        return path


class RefuseYoutubeTest(FolderTest):
    def test_an_address_of_youtube_in_any_form_is_refused(self) -> None:
        for address in YOUTUBE_ADDRESSES:
            self.assertEqual(self.failure(lambda: guard.refuse_youtube(['yt-dlp', '--proxy', PROXY, address])), REFUSED, address)

    def test_other_platforms_and_plain_arguments_pass(self) -> None:
        guard.refuse_youtube(OTHER_ARGUMENTS)

    def test_facts_that_yt_dlp_took_from_youtube_are_refused(self) -> None:
        for info in ({'id': VIDEO, 'extractor_key': 'Youtube', 'formats': []},
                     {'id': VIDEO, 'extractor': 'youtube:tab'},
                     {'id': 'x', 'formats': [{'url': 'https://rr1---sn-ab.googlevideo.com/videoplayback?id=1'}]},
                     {'id': 'x', 'requested_formats': [{'manifest_url': 'https://manifest.googlevideo.com/api/x'}]}):
            facts = self.facts(info)
            self.assertEqual(self.failure(lambda: guard.refuse_youtube(['yt-dlp', '--load-info-json', str(facts)])), REFUSED,
                             info)

    def test_facts_that_cannot_be_read_are_refused(self) -> None:
        for facts in (self.facts('{not json'), self.folder / 'missing.json'):
            self.assertEqual(self.failure(lambda: guard.refuse_youtube(['yt-dlp', '--load-info-json', str(facts)])), REFUSED)

    def test_facts_of_another_platform_pass(self) -> None:
        facts = self.facts({'id': '1', 'extractor_key': 'Facebook',
                            'formats': [{'url': 'https://video.xx.fbcdn.net/v/t42/clip.mp4?oh=1'}]})
        guard.refuse_youtube(['yt-dlp', '--load-info-json', str(facts)])


class DoorTest(FolderTest):
    """The one door yt-dlp is started through, and the link path behind it, with the program never started."""

    def setUp(self) -> None:
        super().setUp()
        started = mock.patch.object(youtube.subprocess, 'Popen', side_effect=AssertionError('yt-dlp was started'))
        self.popen = started.start()
        self.addCleanup(started.stop)
        # a section asks for certifi's bundle before it reaches the door, and not every machine's Python has certifi
        bundle = mock.patch.dict(sys.modules, {'certifi': SimpleNamespace(where=lambda: '/opt/venv/certifi/cacert.pem')})
        bundle.start()
        self.addCleanup(bundle.stop)

    def test_the_door_starts_no_call_that_reaches_youtube(self) -> None:
        self.assertEqual(self.failure(lambda: youtube.run_ytdlp(['yt-dlp', WATCH], env={}, folder=self.folder, timeout=10)),
                         REFUSED)
        self.popen.assert_not_called()

    def test_the_link_path_refuses_a_youtube_video_before_yt_dlp_starts(self) -> None:
        target = self.folder / 'clip-1' / 'section.mkv'
        facts = self.facts({'id': VIDEO, 'extractor_key': 'Youtube'})
        for call in (lambda: youtube.fetch_facts(VIDEO, self.folder, PROXY),
                     lambda: youtube.fetch_section(VIDEO, 30.0, 100.0, target, PROXY),
                     lambda: youtube.fetch_section(VIDEO, 30.0, 100.0, target, PROXY, facts=facts)):
            self.assertEqual(self.failure(call), REFUSED)
        self.popen.assert_not_called()


class RunTest(FolderTest):
    """A whole clips run given a link, as the service runs it, with the real modules under it."""

    def refused(self, link: str) -> str:
        clips = clips_kind.Clips(PROXY)
        given = {'link': link}
        run = Run(id='r1', kind='clips', workflow_id='w', workflow_name=None, resume_url=None, given=given,
                  plan=Plan(clips.plan(given, {})), accepted_at=0.0)
        folder = self.folder / 'runs' / 'r1'
        folder.mkdir(parents=True, exist_ok=True)
        return self.failure(lambda: clips.do(Work(run, folder, self.folder, lambda: None)))

    def test_a_youtube_link_is_refused_before_anything_leaves_for_it(self) -> None:
        # no program started, no connection made: not to YouTube and not to the address bought for this server
        with mock.patch.object(youtube.subprocess, 'Popen', side_effect=AssertionError('yt-dlp was started')) as started, \
                mock.patch('socket.socket.connect', side_effect=AssertionError('a connection was made')) as connected:
            for link, word in ((WATCH, REFUSED), (f'https://youtu.be/{VIDEO}', REFUSED), (f'https://m.youtube.com/shorts/{VIDEO}', REFUSED),
                               ('https://rr3---sn-4g5e6nsz.googlevideo.com/videoplayback?expire=1&itag=18', 'bad-link')):
                with self.subTest(link=link):
                    self.assertEqual(self.refused(link), word)
        started.assert_not_called()
        connected.assert_not_called()


class ExtractorsTest(unittest.TestCase):
    def test_yt_dlp_is_told_to_load_no_youtube_extractor(self) -> None:
        self.assertEqual(guard.NO_YOUTUBE_EXTRACTORS, ['--use-extractors', 'default,-.*youtube.*'])
        for name in ('youtube', 'youtube:tab', 'youtubeytbe', 'youtubelivestreamembed', 'web.archive:youtube'):
            excluded = guard.NO_YOUTUBE_EXTRACTORS[1].split(',')[1][1:]
            self.assertTrue(re.fullmatch(excluded, name, re.I), name)

    def test_with_the_real_yt_dlp_no_youtube_extractor_can_be_reached(self) -> None:
        try:
            import yt_dlp
        except ImportError:
            self.skipTest('yt-dlp is not installed here')
        # a proxy that refuses every connection: if an extractor were loaded, its request would fail here, not leave
        options = yt_dlp.parse_options(['--ignore-config', '--quiet', '--no-warnings', '--proxy', 'http://127.0.0.1:9',
                                        *guard.NO_YOUTUBE_EXTRACTORS]).ydl_opts
        with yt_dlp.YoutubeDL({**options, 'ignoreerrors': False}) as ydl:  # the command line only reports the error
            for key in ('Youtube', 'YoutubeTab', 'YoutubeYtBe', 'YoutubeLivestreamEmbed'):
                with self.assertRaises(yt_dlp.utils.DownloadError) as refused:
                    ydl.extract_info(WATCH, download=False, ie_key=key)
                self.assertIn('No suitable extractor', str(refused.exception), key)


class NetworkTest(unittest.TestCase):
    def test_the_media_service_resolves_youtubes_entry_hosts_to_nowhere(self) -> None:
        text = COMPOSE.read_text(encoding='utf-8')
        service = re.search(r'\n  media:\n(.*?)\n  [a-z]', text, re.S)
        self.assertIsNotNone(service, 'the media service in compose.yaml')
        mapped = set(re.findall(r"^\s+- '([a-z0-9.-]+):0\.0\.0\.0'$", service.group(1), re.M))
        self.assertTrue(guard.ENTRY_HOSTS, 'the entry hosts come from the guard')
        self.assertEqual(set(guard.ENTRY_HOSTS) - mapped, set())


if __name__ == '__main__':
    unittest.main()

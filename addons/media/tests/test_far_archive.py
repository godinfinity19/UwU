"""One video out of a far archive: the bytes asked for by range, inflated into one file, over real HTTP."""

import contextlib
import dataclasses
import errno
import http.client
import io
import random
import shutil
import struct
import tempfile
import threading
import traceback
import unittest
import zipfile
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

from uwu_media import far_archive
from uwu_media.far_archive import DEFLATED, STORED, FarVideo, fetch_video
from uwu_media.intake import READ_BYTES, ROOM_MARGIN_BYTES
from uwu_media.runs import Failed

MARK = 'X-Goog-Signature=made-up-for-this-test'
ADDRESS = f'https://storage.googleapis.com/dataportability-export/videos.zip?X-Goog-Expires=21600&{MARK}'
TEN_VIDEOS = [random.Random(number).randbytes(120_000 + 7_000 * number) for number in range(10)]
"""Random bytes, as a video is to a packer: deflated, they come out larger than they went in."""


def packed_archive(videos: list[bytes], method: int = DEFLATED) -> tuple[bytes, list[FarVideo]]:
    """A zip of `videos` as `zipfile` writes one, and where each lies in it, as the control plane would tell."""
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, 'w', compression=method) as archive:
        for number, video in enumerate(videos):
            archive.writestr(f'YouTube/videos/video-{number}.mp4', video)
    data, told = packed.getvalue(), []
    with zipfile.ZipFile(packed) as archive:
        for entry in archive.infolist():
            name, extra = struct.unpack_from('<HH', data, entry.header_offset + 26)
            told.append(FarVideo(ADDRESS, entry.header_offset + 30 + name + extra, entry.compress_size, entry.file_size,
                                 entry.compress_type, entry.CRC))
    return data, told


class Storage(BaseHTTPRequestHandler):
    """Google's storage as the tests stand it up: one object served by ranges, each request and each byte counted."""

    def log_message(self, *_args: object) -> None:
        pass

    def do_GET(self) -> None:  # noqa: N802 - the name http.server asks for
        far = self.server.far
        first, last = (int(number) for number in self.headers['range'].removeprefix('bytes=').split('-'))
        far.asked.append((self.path, first, last))
        told = far.script.pop(0) if far.script else far.always
        if told.get('garbled'):
            self.wfile.write(b'no answer HTTP knows\r\n')
            return
        body = far.data[first:last + 1 + told.get('beyond', 0)]
        headers = {'content-range': f'bytes {first}-{last}/{len(far.data)}', 'content-length': str(len(body))}
        self.send_response(told.get('status', 206))
        for name, value in {**headers, **told.get('headers', {})}.items():
            if value is not None:
                self.send_header(name, value)
        self.end_headers()
        body = body[:told.get('cut')]  # fewer bytes than were promised, then the connection closes: a broken line
        far.sent += len(body)
        self.wfile.write(body)
        if told.get('silent'):  # the connection stays, and nothing more comes until the other end leaves
            with contextlib.suppress(ConnectionError):
                self.rfile.read(1)


class FarTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.home, True)
        self.target = self.home / 'intake' / '1385' / 'file'
        self.data, self.sent, self.asked, self.hosts, self.waits = b'', 0, [], [], []
        self.script: list[dict] = []  # how the next requests are answered, one each
        self.always: dict = {}  # and every request after them
        server = ThreadingHTTPServer(('127.0.0.1', 0), Storage)
        server.far = self
        threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.port = server.server_address[1]

    def connect(self, host: str) -> http.client.HTTPConnection:
        """The local server in Google's place: the address is still checked as the real one, and no request leaves."""
        self.hosts.append(host)
        return http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)

    def fetch(self, video: FarVideo, **how: object) -> None:
        fetch_video(video, self.target, **{'connect': self.connect, 'sleep': self.waits.append, **how})

    def refused(self, video: FarVideo, **how: object) -> str:
        """The word a fetch ends with, once it is seen to have left nothing behind."""
        with self.assertRaises(Failed) as caught:
            self.fetch(video, **how)
        self.assertEqual(list(self.target.parent.glob('*')), [])
        return caught.exception.code


class OneVideoTest(FarTest):
    def test_one_video_of_ten_comes_out_and_no_other_byte_leaves_the_server(self) -> None:
        self.data, told = packed_archive(TEN_VIDEOS)
        video = told[6]
        self.fetch(video)
        self.assertEqual(self.target.read_bytes(), TEN_VIDEOS[6])
        self.assertEqual(self.sent, video.packed)
        path = ADDRESS.removeprefix('https://storage.googleapis.com')
        self.assertEqual(self.asked, [(path, video.offset, video.offset + video.packed - 1)])
        self.assertEqual(self.hosts, ['storage.googleapis.com'])
        self.assertEqual([entry.name for entry in self.target.parent.iterdir()], ['file'])

    def test_a_stored_video_comes_out_just_as_it_lies(self) -> None:
        self.data, told = packed_archive(TEN_VIDEOS[:3], STORED)
        self.fetch(told[1])
        self.assertEqual(self.target.read_bytes(), TEN_VIDEOS[1])
        self.assertEqual(self.sent, len(TEN_VIDEOS[1]))

    def test_a_piece_that_inflates_to_far_more_than_one_read_is_written_in_full(self) -> None:
        still = bytes(5 * 1024 * 1024) + b'the end'
        self.data, told = packed_archive([still])
        self.fetch(told[0])
        self.assertEqual(self.target.read_bytes(), still)

    def test_what_is_left_inside_the_inflater_when_the_packed_bytes_end_is_written_too(self) -> None:
        still = bytes(READ_BYTES + 100)  # its last packed byte is read while the last hundred have not come out
        self.data, told = packed_archive([still])
        self.fetch(told[0])
        self.assertEqual(self.target.read_bytes(), still)


class BrokenLineTest(FarTest):
    def test_a_line_that_breaks_in_the_middle_goes_on_from_the_next_byte(self) -> None:
        for method in (DEFLATED, STORED):
            with self.subTest(method=method):
                self.data, told = packed_archive(TEN_VIDEOS, method)
                video, self.sent, self.asked = told[2], 0, []
                self.script = [{'cut': 1_000}, {'cut': 50_000}]
                self.fetch(video)
                self.assertEqual(self.target.read_bytes(), TEN_VIDEOS[2])
                last = video.offset + video.packed - 1
                self.assertEqual([asked[1:] for asked in self.asked],
                                 [(video.offset, last), (video.offset + 1_000, last), (video.offset + 51_000, last)])
                self.assertEqual(self.sent, video.packed)

    def test_a_line_gone_silent_is_broken_and_what_it_had_brought_is_kept(self) -> None:
        self.data, told = packed_archive(TEN_VIDEOS[:1])
        self.script = [{'cut': 1_000, 'silent': True}]
        self.fetch(told[0], connect=lambda _host: http.client.HTTPConnection('127.0.0.1', self.port, timeout=0.3))
        self.assertEqual(self.target.read_bytes(), TEN_VIDEOS[0])
        self.assertEqual([asked[1] - told[0].offset for asked in self.asked], [0, 1_000])

    def test_an_answer_nobody_can_read_is_a_broken_line(self) -> None:
        self.data, told = packed_archive(TEN_VIDEOS[:1])
        self.script = [{'garbled': True}]
        self.fetch(told[0])
        self.assertEqual((self.target.read_bytes(), self.waits), (TEN_VIDEOS[0], [1]))

    def test_an_answer_that_does_not_say_its_length_is_read_to_the_ranges_end(self) -> None:
        self.data, told = packed_archive(TEN_VIDEOS[:2], STORED)
        self.script = [{'headers': {'content-length': None}, 'beyond': 500}]
        self.fetch(told[0])
        self.assertEqual(self.target.read_bytes(), TEN_VIDEOS[0])

    def test_a_line_that_brings_nothing_is_given_up_after_longer_and_longer_waits(self) -> None:
        self.data, told = packed_archive(TEN_VIDEOS[:1])
        self.always = {'cut': 0}
        self.assertEqual(self.refused(told[0]), 'line-broke')
        self.assertEqual(self.waits, [1, 2, 4, 8, 16])
        self.assertEqual(len(self.asked), 6)

    def test_a_byte_that_comes_starts_the_waits_again(self) -> None:
        self.data, told = packed_archive(TEN_VIDEOS[:1])
        self.script = [{'cut': 0}, {'cut': 0}, {'cut': 10}, {'cut': 0}]
        self.fetch(told[0])
        self.assertEqual(self.waits, [1, 2, 1, 2])

    def test_a_line_that_breaks_again_and_again_is_given_up_even_while_it_moves(self) -> None:
        self.data, told = packed_archive(TEN_VIDEOS[:1])
        self.always = {'cut': 100}
        self.assertEqual(self.refused(told[0]), 'line-broke')
        self.assertEqual(len(self.asked), 101)

    def test_an_answer_that_says_later_is_asked_again(self) -> None:
        self.data, told = packed_archive(TEN_VIDEOS[:1])
        self.script = [{'status': 500}, {'status': 503}, {'status': 429}, {'status': 408}]
        self.fetch(told[0])
        self.assertEqual(self.target.read_bytes(), TEN_VIDEOS[0])
        self.assertEqual(self.waits, [1, 2, 4, 8])

    def test_a_server_that_cannot_be_reached_is_a_broken_line(self) -> None:
        self.data, told = packed_archive(TEN_VIDEOS[:1])

        def nobody(_host: str) -> http.client.HTTPConnection:
            raise ConnectionRefusedError

        self.assertEqual(self.refused(told[0], connect=nobody), 'line-broke')


class WrongAnswerTest(FarTest):
    def setUp(self) -> None:
        super().setUp()
        self.data, told = packed_archive(TEN_VIDEOS[:3])
        self.video = told[1]

    def answered(self, **told: object) -> str:
        """The word a fetch ends with when Google answers so, after asking once and waiting for nothing."""
        self.script, self.asked = [told], []
        word = self.refused(self.video)
        self.assertEqual((len(self.asked), self.waits), (1, []))
        return word

    def test_the_whole_object_in_place_of_the_range_is_refused(self) -> None:
        self.assertEqual(self.answered(status=200), 'not-a-range')

    def test_a_range_that_is_not_the_one_asked_for_is_refused(self) -> None:
        first, last = self.video.offset, self.video.offset + self.video.packed - 1
        for headers in (
            {'content-range': f'bytes 0-{self.video.packed - 1}/{len(self.data)}'},
            {'content-range': f'bytes {first}-{last - 1}/{len(self.data)}'},
            {'content-range': f'bytes */{len(self.data)}'},
            {'content-range': ''},
            {'content-length': str(self.video.packed + 5)},
            {'content-encoding': 'gzip'},
        ):
            with self.subTest(headers=headers):
                self.assertEqual(self.answered(headers=headers), 'not-a-range')

    def test_a_redirect_is_followed_nowhere(self) -> None:
        for status in (300, 301, 302, 303, 307, 308):
            with self.subTest(status=status):
                self.hosts = []
                elsewhere = {'location': 'https://elsewhere.example/videos.zip'}
                self.assertEqual(self.answered(status=status, headers=elsewhere), 'redirected')
                self.assertEqual(self.hosts, ['storage.googleapis.com'])

    def test_an_address_that_is_no_longer_taken_says_so(self) -> None:
        for status in (400, 403, 404, 410):
            with self.subTest(status=status):
                self.assertEqual(self.answered(status=status), 'address-refused')

    def test_a_range_past_the_end_of_the_object_is_not_the_range(self) -> None:
        self.assertEqual(self.answered(status=416), 'not-a-range')


class AddressTest(FarTest):
    def setUp(self) -> None:
        super().setUp()
        self.data, told = packed_archive(TEN_VIDEOS[:1])
        self.video = told[0]

    def at(self, address: object) -> FarVideo:
        return dataclasses.replace(self.video, address=address)

    def test_only_googles_storage_over_https_is_ever_asked(self) -> None:
        for address in (
            'http://storage.googleapis.com/videos.zip',
            'https://storage.googleapis.com.elsewhere.example/videos.zip',
            'https://elsewherestorage.googleapis.com/videos.zip',
            'https://www.googleapis.com/videos.zip',
            'https://elsewhere.example/storage.googleapis.com',
            'https://storage.googleapis.com@elsewhere.example/videos.zip',
            'https://someone@storage.googleapis.com/videos.zip',
            'https://elsewhere.example\\.storage.googleapis.com/videos.zip',
            'https://storage.googleapis.com:8443/videos.zip',
            'https://storage.googleapis.com:port/videos.zip',
            'https://[storage.googleapis.com/videos.zip',
            # names no host can have, which the machine's own lookup refuses in its own way
            'https://.storage.googleapis.com/videos.zip',
            'https://export..storage.googleapis.com/videos.zip',
            f'https://{"a" * 64}.storage.googleapis.com/videos.zip',
            'https://storage.googleapis.com/videos .zip',
            'https://storage.googleapis.com/videos.zip\r\nx-more: 1',
            'https://storage.googleapis.com/vidéos.zip',
            'https://storage.googleapis.com/' + 'a' * 9_000,
            '',
            None,
        ):
            with self.subTest(address=str(address)[:80]):
                self.assertEqual(self.refused(self.at(address)), 'bad-address')
        self.assertEqual(self.hosts, [])

    def test_a_buckets_own_host_is_googles_storage_too(self) -> None:
        self.fetch(self.at('https://Export.Storage.GoogleAPIs.com:443/videos.zip'))
        self.assertEqual(self.hosts, ['export.storage.googleapis.com'])
        self.assertEqual([asked[0] for asked in self.asked], ['/videos.zip'])
        self.fetch(self.at('https://an_export-1.storage.googleapis.com/videos.zip'))  # a bucket's name may hold both

    def test_no_failure_puts_the_address_where_it_would_be_logged(self) -> None:
        def refusing(_host: str) -> http.client.HTTPConnection:
            raise OSError(f'could not open {ADDRESS}')

        cases = {
            'line-broke': (self.video, {}, {'connect': refusing}),
            'not-a-range': (self.video, {'status': 200}, {}),
            'redirected': (self.video, {'status': 302, 'headers': {'location': ADDRESS}}, {}),
            'address-refused': (self.video, {'status': 403}, {}),
            'bad-address': (self.at(f'{ADDRESS} '), {}, {}),
        }
        printed = io.StringIO()
        with contextlib.redirect_stdout(printed), contextlib.redirect_stderr(printed), self.assertNoLogs(level='DEBUG'):
            for word, (video, told, how) in cases.items():
                self.always = told
                with self.subTest(word=word), self.assertRaises(Failed) as caught:
                    self.fetch(video, **how)
                self.assertEqual(caught.exception.code, word)
                self.assertNotIn(MARK, ''.join(traceback.format_exception(caught.exception)))
        self.assertNotIn(MARK, printed.getvalue())
        self.assertNotIn(MARK, repr(self.video))

    def test_left_to_itself_it_asks_over_https_with_the_services_certificate_check(self) -> None:
        opened: list[tuple] = []

        def secure(host: str, *, timeout: float, context: object) -> http.client.HTTPConnection:
            opened.append((host, timeout, context))
            return http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)

        with mock.patch.object(far_archive, 'checked_context', return_value='the check'), \
                mock.patch.object(far_archive.http.client, 'HTTPSConnection', side_effect=secure):
            fetch_video(self.video, self.target)
        self.assertEqual(opened, [('storage.googleapis.com', 60.0, 'the check')])
        self.assertEqual(self.target.read_bytes(), TEN_VIDEOS[0])


class Disk:
    """A file being written, as `open` gives it: every write counted, and one of them refused when `fault` is set."""

    def __init__(self, path: Path, mode: str, fault: int | None) -> None:
        self.file, self.fault, self.written = open(path, mode), fault, 0

    def write(self, data: bytes) -> int:
        if self.fault is not None and self.written:
            raise OSError(self.fault, 'the disk says no')
        self.written += len(data)
        return self.file.write(data)

    def __getattr__(self, name: str) -> object:
        return getattr(self.file, name)

    def __enter__(self) -> 'Disk':
        return self

    def __exit__(self, *_fault: object) -> None:
        self.file.close()


class WhatComesOutTest(FarTest):
    def setUp(self) -> None:
        super().setUp()
        self.data, told = packed_archive(TEN_VIDEOS[:3])
        self.video = told[1]
        self.disks: list[Disk] = []

    def of(self, **changed: object) -> str:
        return self.refused(dataclasses.replace(self.video, **changed))

    def on_a_disk(self, fault: int | None = None) -> mock._patch:
        def opened(path: Path, mode: str) -> Disk:
            self.disks.append(Disk(path, mode, fault))
            return self.disks[-1]

        return mock.patch.object(far_archive, 'open', opened, create=True)

    def test_a_crc_that_is_not_the_told_one_leaves_nothing(self) -> None:
        self.assertEqual(self.of(crc=self.video.crc ^ 1), 'wrong-crc')

    def test_a_size_that_is_not_the_told_one_leaves_nothing(self) -> None:
        for size in (self.video.size - 1, self.video.size + 1):
            with self.subTest(size=size):
                self.assertEqual(self.of(size=size), 'wrong-size')

    def test_packed_bytes_that_are_not_the_videos_stream_leave_nothing(self) -> None:
        for packed in (self.video.packed - 1, self.video.packed + 1, self.video.packed + 100_000):
            with self.subTest(packed=packed):
                self.assertEqual(self.of(packed=packed), 'wrong-size')

    def test_no_more_than_the_told_size_ever_reaches_the_disk(self) -> None:
        self.data, told = packed_archive([bytes(5 * 1024 * 1024)])  # a few kilobytes that inflate to megabytes
        self.video = told[0]
        with self.on_a_disk():
            self.assertEqual(self.of(size=2 * 1024 * 1024 + 5), 'wrong-size')
        self.assertEqual([disk.written for disk in self.disks], [2 * 1024 * 1024])

    def test_bytes_that_are_no_deflate_stream_leave_nothing(self) -> None:
        self.data = self.data[:self.video.offset] + b'\x07' + self.data[self.video.offset + 1:]  # a block type zip has not
        self.assertEqual(self.of(), 'bad-data')

    def test_numbers_no_entry_has_are_refused_before_anything_is_asked(self) -> None:
        for changed in (
            {'offset': -1}, {'offset': True}, {'offset': 1.0}, {'offset': (1 << 40) + 1},
            {'packed': 0}, {'packed': (1 << 40) + 1}, {'size': 0}, {'size': (1 << 40) + 1}, {'crc': -1}, {'crc': 1 << 32},
            {'method': STORED},  # stored, yet not as many bytes packed as whole
            # as long packed as whole, so that nothing but the method is wrong with these
            *({'method': method, 'packed': self.video.size} for method in (1, 12, '8', False)),
        ):
            with self.subTest(changed=changed):
                self.assertEqual(self.of(**changed), 'bad-entry')
        self.assertEqual(self.asked, [])

    def test_a_disk_with_no_room_is_found_before_anything_is_asked(self) -> None:
        enough = self.video.size + ROOM_MARGIN_BYTES
        self.assertEqual(self.refused(self.video, room=lambda _folder: enough - 1), 'no-room')
        self.assertEqual(self.asked, [])
        self.fetch(self.video, room=lambda _folder: enough)
        self.assertEqual(self.target.read_bytes(), TEN_VIDEOS[1])

    def test_left_to_itself_it_counts_the_room_that_is_free(self) -> None:
        nearly_full = mock.Mock(total=1 << 50, used=1 << 50, free=self.video.size)
        with mock.patch.object(far_archive.shutil, 'disk_usage', return_value=nearly_full):
            self.assertEqual(self.refused(self.video), 'no-room')

    def test_a_disk_that_fails_while_the_video_is_written_leaves_nothing(self) -> None:
        self.data, told = packed_archive([bytes(3 * 1024 * 1024)])
        for fault, word in ((errno.ENOSPC, 'no-room'), (errno.EDQUOT, 'no-room'), (errno.EIO, 'disk-failed')):
            with self.subTest(word=word, fault=fault), self.on_a_disk(fault):
                self.assertEqual(self.refused(told[0]), word)

    def test_a_disk_that_will_not_remove_the_part_either_still_ends_with_its_word(self) -> None:
        self.data, told = packed_archive([bytes(3 * 1024 * 1024)])
        stuck = mock.patch.object(Path, 'unlink', side_effect=OSError(errno.EROFS, 'read-only now'))
        with self.on_a_disk(errno.EIO), stuck, self.assertRaises(Failed) as caught:
            self.fetch(told[0])
        self.assertEqual(caught.exception.code, 'disk-failed')

    def test_two_fetches_of_one_video_at_once_never_share_a_part(self) -> None:
        self.script = [{'cut': 50_000}]
        self.fetch(self.video, sleep=lambda _seconds: self.fetch(self.video))  # the second, whole, while the first waits
        self.assertEqual(self.target.read_bytes(), TEN_VIDEOS[1])
        self.assertEqual([entry.name for entry in self.target.parent.iterdir()], ['file'])

    def test_a_fetch_stopped_from_outside_leaves_nothing(self) -> None:
        self.always = {'cut': 10}

        def stopped(_seconds: float) -> None:
            raise KeyboardInterrupt

        with self.assertRaises(KeyboardInterrupt):
            self.fetch(self.video, sleep=stopped)
        self.assertEqual(list(self.target.parent.glob('*')), [])


class MovedTest(FarTest):
    """What a caller hears of a fetch, and how it stops one."""

    def setUp(self) -> None:
        super().setUp()
        self.data, told = packed_archive(TEN_VIDEOS[:3])
        self.video = told[1]
        self.heard: list[int] = []

    def test_the_caller_hears_how_much_is_written_up_to_the_whole_video(self) -> None:
        self.fetch(self.video, moved=self.heard.append)
        self.assertEqual(self.heard, sorted(self.heard))
        self.assertEqual((self.heard[0], self.heard[-1]), (0, len(TEN_VIDEOS[1])))

    def test_a_caller_that_has_waited_enough_stops_the_fetch_with_its_own_word(self) -> None:
        def enough(written: int) -> None:
            if written:
                raise Failed('fetch-slow')

        self.assertEqual(self.refused(self.video, moved=enough), 'fetch-slow')

    def test_a_line_that_brings_nothing_still_asks_the_caller_before_each_try(self) -> None:
        self.always = {'cut': 0}

        def enough(written: int) -> None:
            self.heard.append(written)
            if len(self.heard) == 3:
                raise Failed('fetch-slow')

        self.assertEqual(self.refused(self.video, moved=enough), 'fetch-slow')
        self.assertEqual(len(self.asked), 2)

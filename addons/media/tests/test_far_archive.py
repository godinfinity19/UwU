"""One video out of a far archive: the bytes asked for by range, inflated into one file, over real HTTP."""

import http.client
import io
import random
import shutil
import struct
import tempfile
import threading
import unittest
import zipfile
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from uwu_media.far_archive import DEFLATED, STORED, FarVideo, fetch_video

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
        body = far.data[first:last + 1]
        self.send_response(206)
        self.send_header('content-range', f'bytes {first}-{last}/{len(far.data)}')
        self.send_header('content-length', str(len(body)))
        self.end_headers()
        far.sent += len(body)
        self.wfile.write(body)


class FarTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.home, True)
        self.target = self.home / 'intake' / '1385' / 'file'
        self.data, self.sent, self.asked, self.hosts = b'', 0, [], []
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
        fetch_video(video, self.target, connect=self.connect, **how)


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

    def test_a_stored_video_comes_out_as_it_lies(self) -> None:
        self.data, told = packed_archive(TEN_VIDEOS[:3], STORED)
        self.fetch(told[1])
        self.assertEqual(self.target.read_bytes(), TEN_VIDEOS[1])
        self.assertEqual(self.sent, len(TEN_VIDEOS[1]))

    def test_a_piece_that_inflates_to_far_more_than_one_read_is_written_in_full(self) -> None:
        still = bytes(5 * 1024 * 1024) + b'the end'
        self.data, told = packed_archive([still])
        self.fetch(told[0])
        self.assertEqual(self.target.read_bytes(), still)

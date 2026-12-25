"""The render: the graph each layout is built from, and real renders of a short test card through it."""

import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path, PurePosixPath, PureWindowsPath
from unittest import mock

from uwu_media.clips import framing, inspect, media, render
from uwu_media.clips.edl import Interval
from uwu_media.kinds import clips as clips_kind
from uwu_media.runs import Failed

HAS_FFMPEG = bool(shutil.which('ffmpeg') and shutil.which('ffprobe'))
SHAPE = framing.plan_from_faces([{'cx': 0.5, 'cy': 0.4, 'w': 0.08, 'h': 0.2}] * 6, 6, 1920, 1080)
"""The crops a centred presenter gives on a 1920 x 1080 source: follow is [656, 0, 608, 1080]."""
SCENE = framing.plan_from_scene((0.25, 0.75), 6, 0, 1920, 1080)
"""The crops of a picture without a presenter whose detail is in its middle half: panel is [480, 0, 960, 1080]."""
EVERY = SHAPE | SCENE
"""The crops of every layout, for what holds for them all; follow is the same in both."""
TWO = [Interval(0.0, 1.5), Interval(2.0, 3.0)]
KEPT = 'gte(t,-0.0010)*lt(t,1.4990)+gte(t,1.9990)*lt(t,2.9990)'
MEASURED = {'input_i': '-20.51', 'input_tp': '-5.20', 'input_lra': '3.40', 'input_thresh': '-30.86', 'target_offset': '0.31'}
SQUARE = 'scale=trunc(iw*sar/2)*2:ih,setsar=1'
"""The picture as it is shown, in square pixels, before anything is cropped from it."""
CAPTIONS = PurePosixPath('/var/lib/uwu-media/runs/r1/captions.ass')
ASS = """[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,64,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,3,0,2,60,60,240,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:00:02.50,Default,,0,0,0,,A line burnt in
"""


def stream(path: Path) -> dict:
    """The first stream of a file, as ffprobe says it."""
    answer = media.run(['ffprobe', '-v', 'error', '-show_streams', '-of', 'json', str(path)]).stdout
    return json.loads(answer)['streams'][0]


class GraphTest(unittest.TestCase):
    def test_a_two_interval_follow_plan_keeps_both_stretches_cropped_and_scaled(self) -> None:
        text = render.graph('follow', SHAPE, TWO, None, [])
        # put on the clip's 30 frames a second first: a frame's number then says its time whatever rate the source
        # was recorded at, and a 60-frame source is not cropped, scaled and sharpened twice as often as the clip shows
        self.assertEqual(text, f"[0:v]fps=30,select='{KEPT}',setpts=N,{SQUARE},crop=608:1080:656:0,scale=1080:1920:flags=lanczos,setsar=1,{render.LOOK}[vout]\n")

    def test_the_look_sharpens_with_a_small_kernel_on_the_luma_and_grades_lightly(self) -> None:
        # the first clips were sharpened with `unsharp=5:5:0.45`, which took 26 ms of every frame on customer zero,
        # more than decoding it. This kernel takes 2 ms and gives the picture nearest it (SSIM 0.9989; 2026-11-15)
        self.assertEqual(render.LOOK, "convolution=0m='0 -1 0 -1 9 -1 0 -1 0':0rdiv=1/5,eq=contrast=1.04:saturation=1.07")

    def test_the_small_copy_is_drawn_from_the_finished_picture(self) -> None:
        # after the look and the captions, so what is watched in the page is the clip itself, made smaller
        text = render.graph('follow', SHAPE, TWO, CAPTIONS, [], small=True)
        self.assertTrue(text.endswith(',ass=/var/lib/uwu-media/runs/r1/captions.ass,split=2[vout][whole];[whole]scale=540:960:flags=bicubic[small]\n'), text)
        self.assertNotIn('[small]', render.graph('follow', SHAPE, TWO, CAPTIONS, []))

    def test_the_pictures_graph_does_no_work_on_the_sound(self) -> None:
        # the sound is mastered before the encode, in a process of its own: inside the encode it ran in the one
        # thread that also feeds every picture filter, and cost a 67 s clip 21 s (customer zero, 2026-11-15)
        for layout in render.LAYOUTS:
            text = render.graph(layout, EVERY, TWO, CAPTIONS, [Interval(1.5, 2.5)])
            for word in ('[0:a]', '[1:a]', 'aselect', 'loudnorm', '[aout]'):
                self.assertNotIn(word, text, layout)

    def test_captions_are_burnt_in_last_and_left_out_without_a_file(self) -> None:
        captioned = render.graph('follow', SHAPE, TWO, CAPTIONS, [])
        self.assertTrue(captioned.endswith(f'{render.LOOK},ass=/var/lib/uwu-media/runs/r1/captions.ass[vout]\n'), captioned)
        bare = render.graph('follow', SHAPE, TWO, None, [])
        self.assertTrue(bare.endswith(f'{render.LOOK}[vout]\n'), bare)
        self.assertNotIn(',ass=', bare)

    def test_a_hook_line_is_drawn_in_the_clips_own_encode_after_its_captions(self) -> None:
        # the line was burned in a second encode of the finished clip (ADR-152); a run whose workflow hands it to the
        # render draws it here, and the picture is encoded once (ADR-166). The small copy is cut after it: a page
        # plays what the clip shows.
        line = PurePosixPath('/var/lib/uwu-media/runs/r1/hook.ass')
        both = render.graph('follow', SHAPE, TWO, CAPTIONS, [], small=True, hook=line)
        self.assertTrue(both.endswith(',ass=/var/lib/uwu-media/runs/r1/captions.ass,ass=/var/lib/uwu-media/runs/r1/hook.ass,'
                                      'split=2[vout][whole];[whole]scale=540:960:flags=bicubic[small]\n'), both)
        alone = render.graph('follow', SHAPE, TWO, None, [], hook=line)
        self.assertTrue(alone.endswith(f'{render.LOOK},ass=/var/lib/uwu-media/runs/r1/hook.ass[vout]\n'), alone)
        self.assertNotIn('hook.ass', render.graph('follow', SHAPE, TWO, CAPTIONS, []))

    def test_an_hdr_picture_is_tone_mapped_after_each_crop_and_before_its_scale(self) -> None:
        # YouTube serves an SDR picture beside an HDR one; a video that has HDR alone came out grey (W-76). The tone
        # map works on the pixels the clip keeps, and the scale and the look, made for SDR, come after it
        pq = render.tone_map('smpte2084')
        follow = render.graph('follow', SHAPE, TWO, None, [], hdr='smpte2084')
        self.assertIn(f'crop=608:1080:656:0,{pq},scale=1080:1920:flags=lanczos,setsar=1,{render.LOOK}[vout]', follow)
        # the section's transfer, colours and matrix are said outright, so an untagged frame is mapped all the same
        self.assertTrue(pq.startswith('zscale=tin=smpte2084:pin=bt2020:min=bt2020nc:t=linear:npl=203,'), pq)
        self.assertIn('zscale=tin=arib-std-b67:', render.tone_map('arib-std-b67'))
        for layout in ('dynamic', 'stack', 'panel'):
            self.assertEqual(render.graph(layout, EVERY, TWO, None, [Interval(1.5, 2.5)], hdr='smpte2084').count(pq), 2, layout)
        for layout in render.LAYOUTS:
            self.assertNotIn('tonemap', render.graph(layout, EVERY, TWO, None, [Interval(1.5, 2.5)]), layout)

    def test_the_ceiling_keeps_the_longest_clip_inside_what_instagram_takes(self) -> None:
        # Instagram takes a Reel of 300 MB at most and 25 Mbit/s (its reference, read 2026-12-08), the least of the
        # platforms a clip goes to. The ceiling was 10M and held half the clips against it (W-162)
        ceiling = render.ENCODE[render.ENCODE.index('-maxrate') + 1]
        sound = render.ENCODE[render.ENCODE.index('-b:a') + 1]
        self.assertEqual((ceiling, sound), ('16M', '192k'))
        self.assertEqual((render.TOP_CEILING, render.SOUND_BITS), (16_000_000, 192_000), 'the same numbers, for the sums')
        megabytes = (16e6 + 192e3) * clips_kind.LONGEST_SECONDS / 8 / 1e6
        self.assertLess(megabytes, 300)

    def test_a_longer_clip_is_held_under_a_lower_ceiling_so_its_file_stays_one_the_control_plane_hands_on(self) -> None:
        # the control plane hands on a clip of 200 MiB at most (`MAX_CLIP_BYTES` in the app's
        # `lib/templates/content-repost/engine.ts`, whose test reads CLIP_BYTES here): a run may ask for clips of
        # minutes (ADR-165), and at the whole ceiling one of three minutes would weigh 360 MB
        for seconds in (30.0, 68.4, 90.6):
            self.assertEqual(render.ceiling(seconds), render.TOP_CEILING, f'{seconds}: a clip as long as any made before keeps the whole ceiling')
        longest = clips_kind.MOST_ASKED_SECONDS * clips_kind.LONGEST_SHARE + 1.0
        for seconds in (91.0, 120.0, 183.1, 270.6, longest):
            bits = render.ceiling(seconds)
            # the encoder may spend its buffer on top of the ceiling itself; an MP4's own boxes, generously, are 2%
            weight = (bits * (seconds + render.BUFFER_SECONDS) + render.SOUND_BITS * seconds) / 8 * 1.02
            self.assertLessEqual(weight, 200 * 1024 * 1024, seconds)
            self.assertGreaterEqual(bits, 4_000_000, f'{seconds}: the longest clip a run may ask for still has four megabits a second')
        self.assertEqual((render.ceiling(183.1), render.ceiling(270.6)), (8_400_000, 5_600_000))

    def test_a_longer_clip_is_given_longer_to_encode(self) -> None:
        limits: list[float] = []
        with tempfile.TemporaryDirectory() as folder, \
                mock.patch.object(render.ffmpeg, 'run', lambda args, seconds, progress, log, timeout: limits.append(timeout) or 0.0):
            for length in (68.0, 270.0):
                render.render(Path(folder) / 'src.mkv', Path(folder) / 'clip.mp4', 'follow', SHAPE, [Interval(0.0, length)],
                              None, Path(folder), sound=Path(folder) / 'sound.wav', progress=lambda fraction: None, log=Path(folder) / 'log')
        self.assertEqual(limits, [render.TIMEOUT_SECONDS, 3 * render.TIMEOUT_SECONDS])

    def test_a_clips_encode_names_its_own_ceiling_and_a_buffer_of_two_seconds_of_it(self) -> None:
        self.assertEqual(render.encode(68.4), render.ENCODE)
        long = render.encode(270.6)
        given = dict(zip(long[0::2], long[1::2]))
        self.assertEqual((given['-maxrate'], given['-bufsize']), ('5600k', '11200k'))
        rest = lambda arguments: [value for index, value in enumerate(arguments)  # noqa: E731
                                  if index == 0 or arguments[index - 1] not in ('-maxrate', '-bufsize')]
        self.assertEqual(rest(long), rest(render.ENCODE), 'nothing else of the encode changes with the length')

    def test_a_captions_path_with_a_drive_letter_is_escaped_for_the_graph(self) -> None:
        # The option's level first (\ ' : =), then the graph's (\ ' [ ] , ;): ffmpeg undoes the graph's, then the option's.
        text = render.graph('follow', SHAPE, TWO, PureWindowsPath(r'C:\runs\r1\captions.ass'), [])
        self.assertIn(r',ass=C\\:\\\\runs\\\\r1\\\\captions.ass[vout]', text)

    def test_the_sound_keeps_the_same_stretches_as_the_picture(self) -> None:
        self.assertIn(f"aselect='{KEPT}',asetpts=N/SR/TB", render.voice_graph(TWO))

    def test_the_sound_dips_around_the_join_and_at_both_ends_then_goes_on_in_wide_frames(self) -> None:
        # the cut needs frames of 2 ms; the chain after it does not, and five hundred frames a second through a
        # dozen filters took 26 s a pass where wide ones take 14 s, to the same numbers (customer zero, 2026-11-15)
        joins = '*'.join(f'min(1,abs(t-{at})/0.012)' for at in ('0.0000', '1.5000', '2.5000'))
        self.assertIn(f"asetnsamples=n=96:p=0,aselect='{KEPT}',asetpts=N/SR/TB,volume='{joins}':eval=frame,asetnsamples=n=4096:p=0,{render.voice_chain()},",
                      render.voice_graph(TWO))

    def test_the_mastered_voice_is_kept_as_it_is_while_its_loudness_is_measured(self) -> None:
        text = render.voice_graph(TWO)
        self.assertTrue(text.endswith(f'{render.voice_chain()},asplit=2[tomeasure][kept];[tomeasure]loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json[measured]'), text)

    def test_another_chain_can_stand_where_the_voice_chain_does(self) -> None:
        first = ','.join([render.VOICE_HEAD, render.GATE, render.FIRST_TAIL])
        self.assertIn(f'asetnsamples=n=4096:p=0,{first},asplit=2', render.voice_graph(TWO, chain=first))

    def test_loudness_is_set_in_one_pass_or_from_what_the_first_pass_measured(self) -> None:
        self.assertEqual(render.loudness(None), 'loudnorm=I=-14:TP=-1.5:LRA=11')
        self.assertEqual(render.loudness(MEASURED), 'loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=-20.51:measured_TP=-5.20:measured_LRA=3.40'
                                                    ':measured_thresh=-30.86:offset=0.31:linear=true')

    def test_a_cleaned_voice_is_mastered_on_its_one_channel_and_put_on_both_last(self) -> None:
        # the same sound on two channels is the same work done twice: the chain and the loudness filter run on the
        # one channel, told that it will be heard on two (`dual_mono`), and the last step puts it on both
        one = render.voice_graph(TWO, one_channel=True)
        self.assertTrue(one.startswith('[0:a]aresample=async=1:first_pts=0,asetnsamples=n=96:p=0,'), one)
        self.assertNotIn('pan=', one)
        self.assertTrue(one.endswith('[tomeasure]loudnorm=I=-14:TP=-1.5:LRA=11:dual_mono=true:print_format=json[measured]'), one)
        self.assertEqual(render.loudness(None, one_channel=True), 'loudnorm=I=-14:TP=-1.5:LRA=11:dual_mono=true,aresample=48000,pan=stereo|c0=c0|c1=c0')
        self.assertTrue(render.loudness(MEASURED, one_channel=True).endswith(':offset=0.31:linear=true:dual_mono=true,aresample=48000,pan=stereo|c0=c0|c1=c0'))
        # the section's own sound keeps its channels through the chain
        both = render.voice_graph(TWO)
        self.assertTrue(both.startswith('[0:a]aresample=async=1:first_pts=0,asetnsamples=n=96:p=0,'))
        self.assertNotIn('dual_mono', both)

    def test_dynamic_switches_to_the_tight_crop_in_its_shots_and_stack_shows_two_panels(self) -> None:
        dynamic = render.graph('dynamic', SHAPE, TWO, None, [Interval(1.5, 2.5)])
        self.assertIn('split=2[forwide][fortight];[forwide]crop=608:1080:656:0,scale=1080:1920:flags=lanczos,setsar=1[wide];', dynamic)
        self.assertIn(f"[wide][tight]overlay=enable='gte(t,1.4990)*lt(t,2.4990)',{render.LOOK}[vout]", dynamic)
        self.assertIn("overlay=enable='0'", render.graph('dynamic', SHAPE, TWO, None, []))
        stack = render.graph('stack', SHAPE, TWO, CAPTIONS, [])
        self.assertIn('scale=1080:960:flags=lanczos,setsar=1[top];', stack)
        self.assertIn(f'[top][bottom]vstack=inputs=2,{render.LOOK},ass=', stack)

    def test_a_panel_is_as_wide_as_the_clip_and_lies_over_a_soft_copy_of_its_picture(self) -> None:
        panel = render.graph('panel', SCENE, TWO, CAPTIONS, [])
        self.assertIn('split=2[behind][front];[behind]crop=608:1080:656:0,scale=108:192:flags=area,gblur=', panel)
        self.assertIn('[front]crop=960:1080:480:0,scale=1080:1216:flags=lanczos,setsar=1[panel];', panel)
        self.assertIn(f'[backdrop][panel]overlay=0:268,{render.LOOK},ass=', panel, 'the words are drawn over both, once')

    def test_a_panel_starts_under_the_platforms_bar_and_a_short_one_ends_where_the_captions_begin(self) -> None:
        for name, crop, rows in (('a wide scene', [320, 0, 640, 720], (268, 1216)), ('the whole of a wide picture', [0, 0, 1280, 720], (408, 608)),
                                 ('one nearly as tall as the clip', [430, 0, 420, 720], (34, 1852)), ('a vertical picture', [0, 0, 1080, 1920], (0, 1920))):
            with self.subTest(name):
                self.assertEqual(render.panel_rows(crop), rows)

    def test_an_unknown_layout_or_an_empty_edit_is_refused_before_any_work(self) -> None:
        with self.assertRaises(Failed) as refused:
            render.graph('zoom', SHAPE, TWO, None, [])
        self.assertEqual(refused.exception.code, 'unknown-layout')
        with tempfile.TemporaryDirectory() as folder:
            nowhere = Path(folder) / 'missing.mp4'
            for layout, intervals, word in (('zoom', TWO, 'unknown-layout'), ('follow', [], 'nothing-kept')):
                with self.assertRaises(Failed) as refused:
                    render.render(nowhere, Path(folder) / 'out.mp4', layout, SHAPE, intervals, None, Path(folder), sound=nowhere,
                                  progress=lambda fraction: None, log=Path(folder) / 'ffmpeg.log')
                self.assertEqual(refused.exception.code, word)
            self.assertEqual(list(Path(folder).iterdir()), [], 'nothing was run or written')


@unittest.skipUnless(HAS_FFMPEG, 'ffmpeg is not installed here')
class RealRenderTest(unittest.TestCase):
    """Three seconds of test card and a tone on two channels, 1920 x 1080, rendered as the first try renders a clip."""

    @classmethod
    def setUpClass(cls) -> None:
        cls._home = tempfile.TemporaryDirectory()
        cls.folder = Path(cls._home.name)
        cls.source = cls.folder / 'section.mp4'
        media.run([*media.FFMPEG, '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
                   '-t', '3', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', str(cls.source)])
        cls.captions = cls.folder / 'captions.ass'
        cls.captions.write_text(ASS, encoding='utf-8')
        cls.kept = [Interval(0.0, 1.4), Interval(1.6, 3.0)]

    @classmethod
    def tearDownClass(cls) -> None:
        cls._home.cleanup()

    def test_a_follow_render_is_a_vertical_clip_as_long_as_what_it_keeps(self) -> None:
        said: list[float] = []
        out, sound = self.folder / 'follow.mp4', self.folder / 'follow-sound.wav'
        measured = render.master(self.source, sound, self.kept)
        render.render(self.source, out, 'follow', SHAPE, self.kept, self.captions, self.folder, sound=sound,
                      progress=said.append, log=self.folder / 'ffmpeg.log')
        facts = inspect.measure(out)
        self.assertEqual((facts['width'], facts['height']), (1080, 1920))
        self.assertAlmostEqual(facts['picture_seconds'], 2.8, delta=0.04)
        self.assertAlmostEqual(facts['duration'], 2.8, delta=0.15)
        self.assertIsNotNone(measured, 'the voice was measured before its loudness was set')
        self.assertTrue(said, 'the encode said how far it was')
        self.assertTrue(all(0 <= fraction <= 1 for fraction in said))
        self.assertGreaterEqual(max(said), 0.9)
        self.assertEqual(inspect.verdict(facts), ['too-short'], facts)
        self.assertTrue((self.folder / 'graph-follow.txt').is_file(), 'the graph is kept beside the run')
        # the sound was mastered first and given to the encode ready: it is as long as the picture, at the clip's loudness
        self.assertAlmostEqual(facts['sound_seconds'], 2.8, delta=0.06)
        self.assertLess(abs(facts['picture_minus_sound_seconds']), 0.06, facts)
        self.assertAlmostEqual(facts['loudness_lufs'], render.TARGET_LUFS, delta=1.5)

    def test_a_source_of_an_uneven_frame_rate_keeps_its_picture_on_its_sound(self) -> None:
        # a phone in poor light and a screen recorder write fewer frames for a while. Numbering the kept frames as if
        # the rate were steady moved the picture against the sound by seconds (2.43 s and 5.33 s on 56 s clips)
        uneven, out, sound = self.folder / 'uneven.mp4', self.folder / 'uneven-clip.mp4', self.folder / 'uneven-sound.wav'
        media.run([*media.FFMPEG, '-f', 'lavfi', '-i', 'color=c=0x202020:size=640x360:rate=30:duration=12', '-f', 'lavfi', '-i',
                   'sine=frequency=440:sample_rate=48000:duration=12', '-vf',
                   "drawbox=enable='between(t,9,9.4)':color=white:t=fill,select='lt(t,3)+gte(t,3)*not(mod(n,3))'",
                   '-fps_mode', 'vfr', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', str(uneven)])
        kept = [Interval(0.0, 11.0)]
        render.master(uneven, sound, kept)
        render.render(uneven, out, 'follow', {'follow': [218, 0, 202, 360]}, kept, None, self.folder, sound=sound,
                      progress=lambda fraction: None, log=self.folder / 'ffmpeg.log')
        lumas = subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-i', str(out), '-vf', 'scale=1:1:flags=area,format=gray',
                                '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
        first = next(index for index, luma in enumerate(lumas) if luma > 128)
        self.assertAlmostEqual(first / render.OUT_FPS, 9.0, delta=1.5 / render.OUT_FPS)

    def test_every_frame_of_a_clip_has_its_own_place_in_time(self) -> None:
        # a place reckoned in seconds and back falls a hair short at some frames (123, 245 to 247, 490) and lands on
        # the frame before it: the encoder then drops one of the two and the picture stutters
        kept = [Interval(0.0, 9.0)]
        graph = render.graph('follow', {'follow': [218, 0, 202, 360]}, kept, None, ())
        long = self.folder / 'long.mp4'
        media.run([*media.FFMPEG, '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=9', '-c:v', 'libx264', '-preset', 'ultrafast', str(long)])
        frames = subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-i', str(long), '-filter_complex', graph, '-map', '[vout]',
                                 '-fps_mode', 'passthrough', '-f', 'framecrc', '-'], capture_output=True, check=True, text=True).stdout
        places = [int(line.split(',')[2]) for line in frames.splitlines() if not line.startswith('#')]
        self.assertEqual(places, list(range(9 * render.OUT_FPS)))

    def test_a_source_of_wide_pixels_leaves_as_a_clip_of_square_ones_in_its_true_shape(self) -> None:
        # a square drawn on 1440x1080 of wide pixels (4:3): shown 1920 wide, so 240 stored columns are 320 shown ones.
        # The crop is a third of the way in, on the shown picture, and the clip says its pixels are square
        wide, out, sound = self.folder / 'wide.mp4', self.folder / 'wide-clip.mp4', self.folder / 'wide-sound.wav'
        media.run([*media.FFMPEG, '-f', 'lavfi', '-i', 'color=c=black:size=1440x1080:rate=30:duration=2', '-f', 'lavfi', '-i',
                   'sine=frequency=440:sample_rate=48000:duration=2', '-vf', 'drawbox=x=600:y=420:w=240:h=240:color=white:t=fill,setsar=4/3',
                   '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', str(wide)])
        facts = media.probe(wide)
        self.assertEqual(facts['width'], 1920)
        kept = [Interval(0.0, 1.5)]
        render.master(wide, sound, kept)
        render.render(wide, out, 'follow', {'follow': [656, 0, 608, 1080]}, kept, None, self.folder, sound=sound,
                      progress=lambda fraction: None, log=self.folder / 'ffmpeg.log')
        self.assertEqual(stream(out)['sample_aspect_ratio'], '1:1')
        row = subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-i', str(out), '-frames:v', '1', '-vf', 'crop=1080:2:0:959,format=gray',
                              '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout[:1080]
        white = sum(luma > 128 for luma in row)
        self.assertAlmostEqual(white, 320 * 1080 / 608, delta=12, msg='the square is as wide as it is tall, shown')
        still = self.folder / 'wide.jpg'
        render.still(wide, still, 'follow', {'follow': [656, 0, 608, 1080]}, 1.0, 1.0, None)
        self.assertEqual(stream(still)['sample_aspect_ratio'], '1:1')

    def test_the_same_encode_writes_the_clips_small_copy(self) -> None:
        # the page plays this one: a tenth of the clip's weight, a keyframe every second, its index first
        out, sound, small = self.folder / 'with-small.mp4', self.folder / 'with-small-sound.wav', self.folder / 'with-small-preview.mp4'
        render.master(self.source, sound, self.kept)
        render.render(self.source, out, 'follow', SHAPE, self.kept, self.captions, self.folder, sound=sound, preview=small,
                      progress=lambda fraction: None, log=self.folder / 'ffmpeg.log')
        answer = json.loads(media.run(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(small)]).stdout)
        picture = next(one for one in answer['streams'] if one['codec_type'] == 'video')
        heard = next(one for one in answer['streams'] if one['codec_type'] == 'audio')
        self.assertEqual((picture['codec_name'], picture['width'], picture['height']), ('h264', 540, 960))
        self.assertEqual((heard['codec_name'], heard['channels']), ('aac', 2))
        self.assertAlmostEqual(float(answer['format']['duration']), 2.8, delta=0.15)
        self.assertEqual((stream(out)['width'], stream(out)['height']), (1080, 1920), 'and the clip itself is whole beside it')

    def test_a_cleaned_voice_given_on_one_channel_is_the_clips_sound_on_both_at_its_loudness(self) -> None:
        voice, out = self.folder / 'one-channel.wav', self.folder / 'one-channel-out.wav'
        media.run([*media.FFMPEG, '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=48000', '-t', '3', '-ac', '1', '-c:a', 'pcm_s16le', str(voice)])
        self.assertIsNotNone(render.master(voice, out, self.kept, one_channel=True))
        heard = stream(out)
        self.assertEqual((heard['sample_rate'], heard['channels']), ('48000', 2))
        self.assertAlmostEqual(float(heard['duration']), 2.8, delta=0.03)
        said = media.run([*render.FFMPEG_INFO, '-i', str(out), '-af', inspect.SOUND_CHECK, '-f', 'null', '-']).stderr
        # measured as the clip carries it, on both channels: the target, not three units under it
        self.assertAlmostEqual(float(inspect.LOUDNESS_LINE.findall(said)[-1]), render.TARGET_LUFS, delta=1.5)
        apart = media.run([*render.FFMPEG_INFO, '-i', str(out), '-af', 'pan=mono|c0=c0-c1,astats=metadata=0', '-f', 'null', '-']).stderr
        self.assertIn('Peak level dB: -inf', apart, 'the two channels are the same sound')

    def test_a_still_is_one_finished_vertical_frame(self) -> None:
        out = self.folder / 'still.jpg'
        render.still(self.source, out, 'follow', SHAPE, 1.0, 1.0, self.captions)
        picture = stream(out)
        self.assertEqual((picture['width'], picture['height']), (1080, 1920))

    def test_a_panel_render_shows_its_scene_sharp_and_what_is_around_it_soft(self) -> None:
        out = self.folder / 'panel.jpg'
        render.still(self.source, out, 'panel', SCENE, 1.0, 1.0, None)
        picture = stream(out)
        self.assertEqual((picture['width'], picture['height']), (1080, 1920))

        def edges(first: int, rows: int) -> float:
            """How much the picture's lines stand out between two rows, by ffmpeg's own edge detector."""
            said = media.run(['ffprobe', '-v', 'error', '-f', 'lavfi', '-i',
                              f"movie={render.filter_path(out)},crop=1080:{rows}:0:{first},edgedetect,signalstats",
                              '-show_entries', 'frame_tags=lavfi.signalstats.YAVG', '-of', 'csv=p=0']).stdout
            return float(said.strip().strip(','))

        self.assertGreater(edges(300, 1100), 10 * max(edges(0, 250), edges(1500, 400), 0.05))

    def test_an_hdr_section_keeps_its_colours_only_with_the_tone_map(self) -> None:
        # the test card made HDR as YouTube serves it (PQ, BT.2020, 10 bits, its white at 203 nits as HDR video puts
        # SDR's): probed as HDR, and read without the tone map its colours fade, as a video with HDR alone did (W-76)
        pq = self.folder / 'section-pq.mkv'
        to_pq = ('setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv,zscale=t=linear:npl=203,'
                 'format=gbrpf32le,zscale=p=bt2020,zscale=t=smpte2084:m=bt2020nc:r=tv:npl=203,format=yuv420p10le')
        media.run([*media.FFMPEG, '-i', str(self.source), '-t', '1.5', '-vf', to_pq, '-c:v', 'libx264', '-preset', 'ultrafast',
                   '-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-colorspace', 'bt2020nc', '-an', str(pq)])
        self.assertEqual(media.probe(pq)['hdr'], 'smpte2084')
        self.assertIsNone(media.probe(self.source)['hdr'])

        def colourfulness(hdr: str | None, picture: Path) -> float:
            out = self.folder / f'{picture.stem}-{hdr}.png'
            render.still(picture, out, 'follow', SHAPE, 1.0, 1.0, None, hdr=hdr)
            said = media.run([*render.FFMPEG_INFO, '-i', str(out), '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.SATAVG',
                              '-f', 'null', '-']).stderr
            return float(said.rsplit('lavfi.signalstats.SATAVG=', 1)[1].split()[0])

        sdr = colourfulness(None, self.source)
        self.assertGreater(colourfulness('smpte2084', pq), 0.8 * sdr, 'tone-mapped, the colours stay near the SDR picture')
        self.assertLess(colourfulness(None, pq), 0.5 * sdr, 'read as SDR, they fade')

    def test_a_clips_sound_is_lent_on_one_channel_cut_as_the_clip_is_and_not_mastered(self) -> None:
        # what the workflow's model hears before the clip exists (ADR-166): the words and their times are the clip's
        out = self.folder / 'heard.ogg'
        render.heard(self.source, out, self.kept)
        sound = stream(out)
        self.assertEqual((sound['codec_name'], sound['channels']), ('opus', 1))
        self.assertAlmostEqual(float(sound['duration']), 2.8, delta=0.05)
        self.assertEqual(out.read_bytes()[:4], b'OggS')
        self.assertLess(out.stat().st_size, 2.8 * render.HEARD_BITS / 8 * 1.5 + 4096, 'four minutes are about a megabyte')

    def test_a_render_handed_a_hook_line_draws_it_in_the_one_encode(self) -> None:
        out, sound, line = self.folder / 'hooked.mp4', self.folder / 'hooked-sound.wav', self.folder / 'hook.ass'
        render.master(self.source, sound, self.kept)
        line.write_text(ASS, encoding='utf-8')
        render.render(self.source, out, 'follow', SHAPE, self.kept, self.captions, self.folder, sound=sound, hook=line,
                      progress=lambda fraction: None, log=self.folder / 'ffmpeg.log')
        self.assertEqual((stream(out)['width'], stream(out)['height']), (1080, 1920))
        self.assertIn(f',ass={render.filter_path(line)}[vout]', (self.folder / 'graph-follow.txt').read_text(encoding='utf-8'))

    def test_the_sound_alone_is_cut_and_mastered_as_the_clip_carries_it(self) -> None:
        out = self.folder / 'voice.wav'
        measured = render.master(self.source, out, self.kept)
        sound = stream(out)
        self.assertEqual((sound['sample_rate'], sound['channels']), ('48000', 2), 'as many channels as the section, at 48 kHz')
        self.assertAlmostEqual(float(sound['duration']), 2.8, delta=0.03)
        self.assertIsNotNone(measured)
        self.assertEqual(sorted(path.name for path in self.folder.glob('voice*')), ['voice.wav'], 'what it worked from is gone')

    def test_silence_is_mastered_in_one_pass_and_says_it_measured_nothing(self) -> None:
        silent = self.folder / 'silent.wav'
        media.run([*media.FFMPEG, '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000', '-t', '3', '-c:a', 'pcm_s16le', str(silent)])
        out = self.folder / 'silence-out.wav'
        self.assertIsNone(render.master(silent, out, self.kept))
        self.assertAlmostEqual(float(stream(out)['duration']), 2.8, delta=0.03)


if __name__ == '__main__':
    unittest.main()

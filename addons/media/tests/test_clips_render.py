"""The render: the graph each layout is built from, and real renders of a short test card through it."""

import json
import shutil
import tempfile
import unittest
from pathlib import Path, PurePosixPath, PureWindowsPath

from uwu_media.clips import framing, inspect, media, render
from uwu_media.clips.edl import Interval
from uwu_media.runs import Failed

HAS_FFMPEG = bool(shutil.which('ffmpeg') and shutil.which('ffprobe'))
SHAPE = framing.plan_from_faces([{'cx': 0.5, 'cy': 0.4, 'w': 0.08, 'h': 0.2}] * 6, 6, 1920, 1080)
"""The crops a centred presenter gives on a 1920 x 1080 source: follow is [656, 0, 608, 1080]."""
TWO = [Interval(0.0, 1.5), Interval(2.0, 3.0)]
KEPT = 'gte(t,-0.0010)*lt(t,1.4990)+gte(t,1.9990)*lt(t,2.9990)'
MEASURED = {'input_i': '-20.51', 'input_tp': '-5.20', 'input_lra': '3.40', 'input_thresh': '-30.86', 'target_offset': '0.31'}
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
        text = render.graph('follow', SHAPE, TWO, None, [], None)
        picture = f"[0:v]select='{KEPT}',setpts=N/FRAME_RATE/TB,crop=608:1080:656:0,scale=1080:1920:flags=lanczos,{render.LOOK}"
        self.assertTrue(text.startswith(picture), text)
        self.assertIn(f"aselect='{KEPT}',asetpts=N/SR/TB", text)

    def test_captions_are_burnt_in_last_and_left_out_without_a_file(self) -> None:
        captioned = render.graph('follow', SHAPE, TWO, CAPTIONS, [], None)
        self.assertIn(f'{render.LOOK},ass=/var/lib/uwu-media/runs/r1/captions.ass[vout];', captioned)
        bare = render.graph('follow', SHAPE, TWO, None, [], None)
        self.assertIn(f'{render.LOOK}[vout];', bare)
        self.assertNotIn(',ass=', bare)

    def test_a_captions_path_with_a_drive_letter_is_escaped_for_the_graph(self) -> None:
        # The option's level first (\ ' : =), then the graph's (\ ' [ ] , ;): ffmpeg undoes the graph's, then the option's.
        text = render.graph('follow', SHAPE, TWO, PureWindowsPath(r'C:\runs\r1\captions.ass'), [], None)
        self.assertIn(r',ass=C\\:\\\\runs\\\\r1\\\\captions.ass[vout]', text)

    def test_the_sound_dips_around_the_join_and_at_both_ends(self) -> None:
        joins = '*'.join(f'min(1,abs(t-{at})/0.012)' for at in ('0.0000', '1.5000', '2.5000'))
        self.assertIn(f"volume='{joins}':eval=frame,{render.voice_chain()}", render.graph('follow', SHAPE, TWO, None, [], None))

    def test_the_voice_is_normalised_in_one_pass_or_by_the_gain_the_first_pass_measured(self) -> None:
        one = render.graph('follow', SHAPE, TWO, None, [], None)
        self.assertTrue(one.endswith(f'{render.voice_chain()},loudnorm=I=-14:TP=-1.5:LRA=11[aout]\n'), one)
        two = render.graph('follow', SHAPE, TWO, None, [], MEASURED)
        self.assertIn('loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=-20.51:measured_TP=-5.20:measured_LRA=3.40'
                      ':measured_thresh=-30.86:offset=0.31:linear=true[aout]', two)

    def test_a_cleaned_voice_comes_from_the_second_input_on_both_channels(self) -> None:
        text = render.graph('follow', SHAPE, TWO, None, [], None, '[1:a]')
        self.assertIn('[1:a]aresample=async=1:first_pts=0,pan=stereo|c0=c0|c1=c0,asetnsamples=n=96:p=0,', text)
        self.assertIn('[0:a]aresample=async=1:first_pts=0,asetnsamples', render.graph('follow', SHAPE, TWO, None, [], None))

    def test_dynamic_switches_to_the_tight_crop_in_its_shots_and_stack_shows_two_panels(self) -> None:
        dynamic = render.graph('dynamic', SHAPE, TWO, None, [Interval(1.5, 2.5)], None)
        self.assertIn('split=2[forwide][fortight];[forwide]crop=608:1080:656:0,scale=1080:1920:flags=lanczos[wide];', dynamic)
        self.assertIn(f"[wide][tight]overlay=enable='gte(t,1.4990)*lt(t,2.4990)',{render.LOOK}[vout]", dynamic)
        self.assertIn("overlay=enable='0'", render.graph('dynamic', SHAPE, TWO, None, [], None))
        stack = render.graph('stack', SHAPE, TWO, CAPTIONS, [], None)
        self.assertIn('scale=1080:960:flags=lanczos[top];', stack)
        self.assertIn(f'[top][bottom]vstack=inputs=2,{render.LOOK},ass=', stack)

    def test_an_unknown_layout_or_an_empty_edit_is_refused_before_any_work(self) -> None:
        with self.assertRaises(Failed) as refused:
            render.graph('zoom', SHAPE, TWO, None, [], None)
        self.assertEqual(refused.exception.code, 'unknown-layout')
        with tempfile.TemporaryDirectory() as folder:
            nowhere = Path(folder) / 'missing.mp4'
            for layout, intervals, word in (('zoom', TWO, 'unknown-layout'), ('follow', [], 'nothing-kept')):
                with self.assertRaises(Failed) as refused:
                    render.render(nowhere, Path(folder) / 'out.mp4', layout, SHAPE, intervals, None, Path(folder),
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
        out = self.folder / 'follow.mp4'
        measured = render.render(self.source, out, 'follow', SHAPE, self.kept, self.captions, self.folder,
                                 progress=said.append, log=self.folder / 'ffmpeg.log')
        facts = inspect.measure(out)
        self.assertEqual((facts['width'], facts['height']), (1080, 1920))
        self.assertAlmostEqual(facts['picture_seconds'], 2.8, delta=0.04)
        self.assertAlmostEqual(facts['duration'], 2.8, delta=0.15)
        self.assertIsNotNone(measured, 'the voice was measured first, then set by one fixed gain')
        self.assertTrue(said, 'the encode said how far it was')
        self.assertTrue(all(0 <= fraction <= 1 for fraction in said))
        self.assertGreaterEqual(max(said), 0.9)
        self.assertEqual(inspect.verdict(facts), ['too-short'], facts)
        self.assertTrue((self.folder / 'graph-follow.txt').is_file(), 'the graph is kept beside the run')

    def test_a_still_is_one_finished_vertical_frame(self) -> None:
        out = self.folder / 'still.jpg'
        render.still(self.source, out, 'follow', SHAPE, 1.0, 1.0, self.captions)
        picture = stream(out)
        self.assertEqual((picture['width'], picture['height']), (1080, 1920))

    def test_the_sound_alone_is_cut_and_mastered_as_the_clip_carries_it(self) -> None:
        out = self.folder / 'voice.wav'
        measured = render.master(self.source, out, self.kept)
        sound = stream(out)
        self.assertEqual((sound['sample_rate'], sound['channels']), ('48000', 2), 'as many channels as the section, at 48 kHz')
        self.assertAlmostEqual(float(sound['duration']), 2.8, delta=0.03)
        self.assertIsNotNone(measured)


if __name__ == '__main__':
    unittest.main()

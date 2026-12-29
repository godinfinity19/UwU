"""Clips: one YouTube link in, vertical captioned clips out. The content-repost template's real run.

The owner's first try (2026-11-13): YouTube's own Arabic captions as they are, the moments chosen from
YouTube's "most replayed" curve, the `follow` frame, and the finished clips kept on this server. Every
step comes from the content-repost prototype, whose clips he has seen.

Each stage works through every clip before the next stage starts, so the bar moves one step at a time.
A clip that fails a step is dropped and the others go on; the run fails only when no clip is left, with
the plain word of the last failure. A clip is made among the working files and moved to the run's `out`
folder, with its poster and its small copy, only once its check has passed: `out` holds the kept clips and
nothing else. Working files go when the run ends; the finished clips stay, and with them `clips.json`: what
each clip was made from, in numbers and plain words, for whoever reads the server after a clip looks wrong.

What takes the time is the render: decoding a 4K section and encoding the clip keep the server's processors
busy by themselves, so nothing is gained by rendering two clips at once (measured: 3%). Everything else is kept
out of its way. The sections are fetched three at a time. The presenter is found on a small copy of each
section instead of the 4K one. Each section's voice is cleaned in the cleaner's own container, and each clip's
sound is then mastered on a thread of its own, while the stages before its render work: the encode is given
the sound ready. The same encode writes the clip's small copy, the one a page plays, and the clip's check
looks at the picture there.

A workflow with model nodes of its own works with the run between its stages (ADR-166). Asked to, the `words`
stage lends each clip's sound and its caption lines while the run is worked (`_lend`): what the workflow's model
hears, and the lines' own times to name a moment by. The `render` stage draws the hook lines its ask hands it in
the clip's one encode (`_handed_lines`). A clip nothing was lent for, or handed no line, is made as it always was.
Handed the model's gateway, the `words` stage also has each clip's captions looked over for misspelt words
(`spelling`), beside the stages that follow, and its render burns what was put right.

A run can make stories instead (the owner's order of 2026-11-27): the same stages, with the moments chosen in
the style the run names (`pick.pick_highlights`, `pick.pick_passage`), and each story kept to the span it was
chosen with, every pause in it, so a highlight lasts STORY_SECONDS to the frame.
"""
from __future__ import annotations

import json
import math
import os
import re
import shutil
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor, as_completed
from contextlib import contextmanager
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Callable, Iterator, Mapping

from ..asking import Send
from ..clips import captions, clock, edl, framing, hook, inspect, media, pick, poster, render, thumb, timeline, voice, youtube
from ..progress import Stage
from ..runs import OUT, WORK, Failed, Findings, Work
from ..sending import send_form
from ..spelling import Corrections, Gateway, gateway_of
from . import owner_file

DEFAULT_COUNT, MOST_CLIPS = 3, 5
SHORTEST_SECONDS, LONGEST_SECONDS = 60.0, 90.0
"""How long a clip's moment is, unless the run says how long its clips last at least (`seconds`, ADR-165)."""
LEAST_ASKED_SECONDS, MOST_ASKED_SECONDS = 30.0, 240.0
"""What a run may ask its clips to last at least. Four minutes at most: a clip may then run to six, and one any
longer would be held under four megabits a second to stay a file the control plane hands on (`render.ceiling`)."""
LONGEST_SHARE = 1.5
"""A moment is at most this many times what its clip was asked to last at least, as a clip of a minute is chosen
up to a minute and a half."""
FLOOR_ROOM_SECONDS = 2.0
"""A moment is chosen this much over what was asked: a clip opens and closes on a word, a little inside its
moment's ends, and is still as long as it was asked to be."""
FORMATS = ('clips', 'stories')
STORY_STYLES = ('highlights', 'passage')
"""How a run's stories are chosen, the first unless the run names another: moments of their own, or one passage
in parts that follow one another."""
DEFAULT_STORIES, MOST_STORIES = 8, 9
"""How many stories a run makes: the owner's eight unless told, nine at most, the ceiling of a publication's
clip number."""
LONGEST_LINK = 300
SECTION_LEAD_SECONDS = 6.0  # a section's picture can start a few seconds after its sound (the prototype's lesson 5)
SECTION_TAIL_SECONDS = 2.0
FACTS_NAME = 'clips.json'
LAYOUT = 'follow'
QUALITY_LINES = {'max': 2160, 'fast': 1440, 'fhd': 1080}
"""How tall a picture a run fetches. The 9:16 crop of a 2160-line picture is 1215 pixels wide, so every one of
the clip's 1080 is real; of a 1440-line picture it is 810, drawn a third larger. `fast` fetches and decodes
under half the pixels. The owner's word (2026-11-15): 4K stays there for whoever wants it. `fhd` (his word of
2026-12-04) fetches the video's Full HD picture, whose crop is 608 pixels wide: the lightest download and the
shortest wait, drawn about 1.8 times larger. A service older than it reads `fhd` as unknown and fetches 4K."""
DEFAULT_QUALITY = 'max'
FETCHED_AT_ONCE = 6
"""How many downloads a run has in flight: for three clips, every section and every small copy at once. YouTube
hands a stream out little faster than it plays, so a section of 80 s takes about 45 s whatever it weighs; three
downloads at a time made a three-clip run wait two rounds (84 s on customer zero)."""
REFETCH_PAUSE_SECONDS = 30.0
"""How long a run waits, once every download has come back, before it asks again for the sections that failed, one
at a time. YouTube's video servers refused two sections of ten in dev run 88 (2026-12-15) while the other eight
arrived through the same address: a refusal of one download, not of the address. A section that ran out of time is not
asked for again."""
LIGHT_AT_ONCE = 3
"""How many clips a light stage works side by side: reading a section's words, finding its presenter and
checking the finished clip each keep about one of the server's six processors busy. The render is not one of
them: it keeps them all busy by itself."""
SMALL = 'small'
"""The folder of a clip's small copy: the same stretch of the video at a few hundred lines, picture alone,
which the presenter is found on. Decoding the 4K section for that took 38 s a clip on customer zero."""
SOUND_TAG = re.compile(r'\[[^\]]*\]')
"""YouTube's captions name a sound in brackets ([موسيقى], [تصفيق]): a caption shows what is said, not that."""
FATAL_CHECKS = frozenset({'no-sound', 'too-short', 'black-picture'})
"""What `inspect` finds that drops a clip. The other findings travel with the clip for the owner to judge."""
VOICE_AS_RECORDED = 'voice-not-cleaned'
"""A clip's check when its voice came back from no cleaner: it is mastered from the section's own sound."""

EXPECTED_ONCE = {'fetch-info': 10.0, 'pick': 2.0, 'store': 3.0}
EXPECTED_PER_CLIP = {'fetch': 15.0, 'words': 5.0, 'frame': 10.0, 'render': 135.0, 'inspect': 9.0}
"""Seconds a clip, on customer zero's server (6 processors), from a run of three 65 s clips of a 4K video on
2026-11-15: 44 s to fetch them all together, 13 s for their words and 28 s for their presenters side by side,
139 s to render each in turn, 17 s to check them side by side. A run of one clip takes longer a clip than
that in the stages that work side by side; the bar only needs each stage's share of the whole. The check's
3 s more since 0.9.0 are its poster's choice, 1.9 s to 2.7 s a clip on the owner's PC and not yet measured on
the server (ISSUES W-172)."""
MEASURED_CLIP_SECONDS = 65.0
"""How long the clips EXPECTED_PER_CLIP was measured on ran: a story's stages are expected to take its share."""
STAGES = ('fetch-info', 'pick', 'fetch', 'words', 'frame', 'render', 'inspect', 'store')
LONG_GATES = 2
"""How many gates (`runs.GATE_SECONDS`) a stage waits for its ask when the workflow asks a model for something first.
The longest it may take, every request to its own limit: 724 s to design and paint the thumbnails before the `store`,
and 1,004 s to hear an owner's chunks before the `pick` in the workflow before this one, which asked every chunk up to
three times (an engine may still run it). A gate of ten minutes let such a run go as `abandoned` while its workflow was
still at work. The app's `media-gates.test.ts` counts both from the workflow document."""

Progress = Callable[[float], None]


@dataclass
class Clip:
    """One clip as it goes through the stages."""
    n: int
    moment: pick.Moment
    folder: Path
    story: bool = False
    """Whether it is a story: it keeps the span it was chosen with, to the frame, and every pause inside it."""
    failure: str | None = None
    stage: str | None = None
    file_start: float = 0.0
    """Where its section was asked to start and to end, in the video's seconds."""
    file_end: float = 0.0
    fetch_tries: int = 0
    """How many times its section was asked for: 2 when the first download was refused (`REFETCH_PAUSE_SECONDS`)."""
    origin: float | None = None
    """The second of the video its section's file begins at (`clock.origin`); None until the file is read."""
    small: Path | None = None
    """Its small copy, once fetched; None when there is none and the presenter is found on the section itself."""
    framed_on: str | None = None
    voice_job: str | None = None
    """The name its sound waits under at the cleaner; None when no cleaner was asked."""
    cleaned: bool | None = None
    """Whether its sound was mastered from its cleaned voice; None until its sound is mastered."""
    hook: str | None = None
    """`drawn` once its render drew the hook line it was handed, `unread` when it was handed one that is no line;
    None for a clip handed none."""
    spelling: dict | None = None
    """How many corrections of its captions' spelling were made, and how many the gateway refused; None for a clip whose
    captions are burned as they were heard."""
    facts: dict = field(default_factory=dict)
    plan: timeline.Timeline | None = None
    framing: dict = field(default_factory=dict)
    file: Path | None = None
    preview: str | None = None
    measured: dict = field(default_factory=dict)
    checks: list[str] = field(default_factory=list)
    chosen: poster.Choice | None = None
    """Where its poster was taken, and why there (`poster.choose`); None until its check has passed."""
    thumb: str | None = None
    """Its thumbnail's name once the store stage has set one on the scene its workflow handed (ADR-167)."""


def _count(given: Mapping[str, object]) -> int:
    value = given.get('count', DEFAULT_COUNT)
    return value if isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= MOST_CLIPS else DEFAULT_COUNT


def _story_style(given: Mapping[str, object]) -> str | None:
    """The style a run's stories are chosen in, or None when it makes clips. A format or a style this service does
    not make is Failed('bad-format'): a run is never made as something it did not ask for."""
    made = given.get('format', FORMATS[0])
    if made not in FORMATS:
        raise Failed('bad-format')
    if made == 'clips':
        return None
    style = given.get('style', STORY_STYLES[0])
    if style not in STORY_STYLES:
        raise Failed('bad-format')
    return str(style)


def _story_count(given: Mapping[str, object]) -> int:
    value = given.get('count', DEFAULT_STORIES)
    return value if isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= MOST_STORIES else DEFAULT_STORIES


def _seconds(given: Mapping[str, object]) -> float | None:
    """How long the run's clips were asked to last at least, or None when it was not told: the moments are then the
    ones the service always chose. A length this service does not make is Failed('bad-length'), a word of its own
    since whoever set it (a workflow's Recipe, a request) can put it right: a customer who asked for clips of three
    minutes is never handed clips of one."""
    value = given.get('seconds')
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not LEAST_ASKED_SECONDS <= value <= MOST_ASKED_SECONDS:
        raise Failed('bad-length')
    return float(value)


def _length_share(given: Mapping[str, object]) -> float:
    """How long the run's clips are expected to be, as a share of the clips the stages were measured on: halfway
    between the shortest and the longest it may make. One when it was not told, or was told a length that is none
    (that run fails at its first stage, and its plan is never worked)."""
    try:
        asked = _seconds(given)
    except Failed:
        return 1.0
    return 1.0 if asked is None else asked * (1 + LONGEST_SHARE) / 2 / MEASURED_CLIP_SECONDS


def _asked_length(given: Mapping[str, object]) -> tuple[str | None, float | None]:
    """The story style a run asked for, and how long its clips last at least when it makes clips: read before the
    video is, so a run that asks for what this service does not make fails before anything is fetched."""
    style = _story_style(given)
    return style, None if style else _seconds(given)


def _moments(given: Mapping[str, object], facts: youtube.Facts, style: str | None, floor: float | None) -> list[pick.Moment]:
    """The moments a run makes: its clips, each as long as the run asked at least (`floor`) when it did, or its
    stories in the style it named."""
    if style is None:
        shortest, longest = (SHORTEST_SECONDS, LONGEST_SECONDS) if floor is None else (floor + FLOOR_ROOM_SECONDS, floor * LONGEST_SHARE)
        return pick.pick(facts.words, facts.heatmap, facts.duration, count=_count(given), shortest=shortest, longest=longest)
    choose = pick.pick_passage if style == 'passage' else pick.pick_highlights
    return choose(facts.words, facts.heatmap, facts.duration, count=_story_count(given))


def _quality(given: Mapping[str, object]) -> str:
    """What the run was asked to fetch, `max` when it was not told or was told something else."""
    value = given.get('quality', DEFAULT_QUALITY)
    return value if isinstance(value, str) and value in QUALITY_LINES else DEFAULT_QUALITY


def _link(given: Mapping[str, object]) -> str:
    value = given.get('link')
    if not isinstance(value, str) or not 0 < len(value) <= LONGEST_LINK:
        raise Failed('bad-link')
    return value


Step = Callable[[Clip, Progress], None]


def _in_turn(work: Work, stage_id: str, alive: list[Clip], step: Step) -> None:
    """One clip after another, each saying how far it is: the stage's share is the clips done and the one at work."""
    for index, clip in enumerate(alive):
        def progress(fraction: float, index: int = index) -> None:
            work.at((index + min(1.0, max(0.0, fraction))) / len(alive))
        try:
            step(clip, progress)
        except Failed as failure:
            clip.failure, clip.stage = failure.code, stage_id
        progress(1.0)


@contextmanager
def _lanes(count: int, name: str) -> Iterator[ThreadPoolExecutor]:
    """`count` pieces of work at a time. Left by a stop, what is under way is finished and nothing in line is begun."""
    with ThreadPoolExecutor(max_workers=count, thread_name_prefix=name) as pool:
        try:
            yield pool
        except BaseException:
            pool.shutdown(wait=False, cancel_futures=True)
            raise


def _side_by_side(work: Work, stage_id: str, alive: list[Clip], step: Step, at_once: int) -> None:
    """`at_once` clips at a time. The stage's share is the clips that have finished: a step is not asked how far it is."""
    with _lanes(at_once, f'clip-{stage_id}') as pool:
        asked = {pool.submit(step, clip, lambda fraction: None): clip for clip in alive}
        for done, future in enumerate(as_completed(asked), start=1):
            try:
                future.result()
            except Failed as failure:
                asked[future].failure, asked[future].stage = failure.code, stage_id
            work.at(done / len(alive))


def _each(work: Work, stage_id: str, clips: list[Clip], step: Step, at_once: int = 1, findings: Findings | None = None) -> None:
    """Do one stage for every clip still standing, `at_once` of them side by side. A clip that fails is dropped;
    none left fails the stage."""
    with work.stage(stage_id, findings):
        alive = [clip for clip in clips if clip.failure is None]
        if at_once > 1 and len(alive) > 1:
            _side_by_side(work, stage_id, alive, step, at_once)
        else:
            _in_turn(work, stage_id, alive, step)
        if alive and all(clip.failure for clip in alive):
            raise Failed(alive[-1].failure or 'no-clips')


class Clips:
    """The clips kind, made with the address this server reaches YouTube through and the cleaner it shares a folder with."""

    def __init__(self, proxy: str, jobs: voice.Jobs | None = None, files: owner_file.Files | None = None,
                 send: Send = send_form) -> None:
        """`files` keeps the files owners send (`intake.Intake`); a service without it fails an owner's run at once."""
        self._proxy, self._files, self._send = proxy, files, send
        self._jobs = jobs if jobs is not None else voice.Jobs()

    def plan(self, given: Mapping[str, object], measured: Mapping[str, object]) -> list[Stage]:
        stories = given.get('format') == 'stories'
        count = _story_count(given) if stories else _count(given)
        share = pick.STORY_SECONDS / MEASURED_CLIP_SECONDS if stories else _length_share(given)
        names, once = (owner_file.STAGES, {**EXPECTED_ONCE, **owner_file.EXPECTED_ONCE}) if owner_file.is_owner_file(given) \
            else (STAGES, EXPECTED_ONCE)
        return [Stage(id=name, expected=once.get(name, EXPECTED_PER_CLIP.get(name, 0.0) * count * share)) for name in names]

    def do(self, work: Work) -> dict[str, object]:
        scratch, out, log = work.folder / WORK, work.folder / OUT, work.folder / 'tools.log'
        scratch.mkdir(parents=True, exist_ok=True)
        out.mkdir(parents=True, exist_ok=True)
        clips: list[Clip] = []
        run_id, jobs, quality = work.folder.name, self._jobs, _quality(work.given)
        ended = threading.Event()
        sounds = ThreadPoolExecutor(max_workers=1, thread_name_prefix='clip-sound')
        spellings = Corrections(run_id, self._send)
        # What each stage found is asked for once the stage is done, and only by a stepped run (ADR-163): the
        # names it reads are set inside the stage.
        found = lambda: {'clips': _facts_of(clips, quality)}  # noqa: E731
        def read() -> tuple[str, str | None, float | None, youtube.Facts]:
            """What the run asked, read before YouTube is asked anything, and then the video's facts."""
            video = youtube.video_id(_link(work.given))
            style, floor = _asked_length(work.given)
            return video, style, floor, youtube.fetch_facts(video, scratch, self._proxy)

        owner = owner_file.OwnerFile(work, self._files, log) if owner_file.is_owner_file(work.given) else None
        try:
            if owner is None:
                # The one stage its workflow may ask for again (ADR-165): YouTube refuses an address for a while and
                # then answers it, and how long to wait and how often to ask are the workflow's to say.
                video, style, floor, facts = work.tried('fetch-info', read, youtube.MAY_PASS, lambda read: {'video': _video_findings(read[3])})
            else:
                style, floor = _asked_length(work.given)
                owner.receive()
                owner.lend_chunks()
            with work.stage('pick', lambda: {'moments': _moment_findings(moments)}, gates=LONG_GATES if owner is not None else 1):
                if owner is not None:
                    facts = owner.facts()
                moments = _moments(work.given, facts, style, floor)
            clips.extend(Clip(n=i + 1, moment=m, folder=scratch / f'clip-{i + 1}', story=style is not None)
                         for i, m in enumerate(moments))
            if owner is None:
                self._fetch(work, video, clips, facts.duration, youtube.facts_file(scratch), QUALITY_LINES[quality], found)
            else:
                owner.cut_sections(clips, SECTION_LEAD_SECONDS, SECTION_TAIL_SECONDS, SMALL, found)

            def words(clip: Clip, _: Progress) -> None:
                _words(clip, facts.words, log, jobs, run_id, floor, _lending(work))
                _ask_for_spelling(clip, spellings, gateway_of(work.handed('words')), _lending(work), log)

            _each(work, 'words', clips, words, LIGHT_AT_ONCE, found)
            # From here each clip's sound is mastered, one after another, beside the stages that do not need it
            # yet: a clip's render asks for its sound and waits only if it is not ready.
            wait = voice.wait_for(sum(float(clip.facts.get('duration') or 0.0) for clip in clips if clip.voice_job))
            ready = {clip.n: sounds.submit(_sound, clip, jobs, log, ended, wait) for clip in clips if clip.failure is None}
            _each(work, 'frame', clips, lambda clip, at: _frame(clip, log), LIGHT_AT_ONCE, found)
            for clip in clips:
                if clip.failure is not None and clip.n in ready:
                    ready[clip.n].cancel()  # no render will ask for it

            def rendered(clip: Clip, at: Progress) -> None:
                _spell(clip, spellings)
                _render(clip, at, log, ready[clip.n], work.handed('render'))

            _each(work, 'render', clips, rendered, findings=found)
            _each(work, 'inspect', clips, lambda clip, at: _inspect(clip, out, log, _lending(work)), LIGHT_AT_ONCE, found)
            with work.stage('store', gates=LONG_GATES):
                _dress(work, clips, out, log)
                return _result(clips, FORMATS[0] if style is None else 'stories')
        finally:
            ended.set()  # a voice still waited for is given up, and no sound is mastered for a run that has ended
            sounds.shutdown(wait=True, cancel_futures=True)
            spellings.close()
            for clip in clips:
                if clip.voice_job is not None:
                    jobs.forget(clip.voice_job)
            _keep_logs(scratch, work.folder)
            _keep_facts(clips, work.folder, quality)
            shutil.rmtree(scratch, ignore_errors=True)
            if owner is not None:
                owner.let_go()

    def _fetch(self, work: Work, video: str, clips: list[Clip], duration: float, facts: Path, lines: int,
               findings: Findings) -> None:
        """Every clip's section and its small copy, the sections asked for first. A section whose download was refused
        is asked for once more, alone, once the others are back (`_fetch_again`); one that fails again drops its clip. A
        small copy that fails drops nothing, and its clip's presenter is then found on the section itself."""
        with work.stage('fetch', findings):
            for clip in clips:
                clip.folder.mkdir(parents=True, exist_ok=True)
                clip.file_start = max(0.0, clip.moment.start - SECTION_LEAD_SECONDS)
                clip.file_end = min(duration, clip.moment.end + SECTION_TAIL_SECONDS)
                clip.fetch_tries = 1
            wanted = [(clip, False, clip.folder / 'section.mkv', youtube.section_picture(lines)) for clip in clips]
            wanted += [(clip, True, clip.folder / SMALL / 'section.mkv', youtube.SMALL_PICTURE) for clip in clips]
            with _lanes(FETCHED_AT_ONCE, 'fetch') as pool:
                asked = {}
                for clip, small, target, picture in wanted:
                    asked[pool.submit(youtube.fetch_section, video, clip.file_start, clip.file_end, target, self._proxy,
                                      facts=facts, picture=picture)] = (clip, small, target)
                for done, future in enumerate(as_completed(asked), start=1):
                    clip, small, target = asked[future]
                    try:
                        future.result()
                        if small:
                            clip.small = target
                    except Failed as failure:
                        if not small:
                            clip.failure, clip.stage = failure.code, 'fetch'
                    work.at(done / len(asked))
            self._fetch_again(video, [clip for clip in clips if clip.failure == 'download-failed'], facts, lines)
            if all(clip.failure for clip in clips):
                raise Failed(clips[-1].failure or 'no-clips')

    def _fetch_again(self, video: str, refused: list[Clip], facts: Path, lines: int) -> None:
        """The sections whose download was refused, asked for once more after a pause, one at a time: from the same
        facts, so YouTube's page is not asked for again. A clip whose second try fails keeps that try's word."""
        if not refused:
            return
        time.sleep(REFETCH_PAUSE_SECONDS)
        for clip in refused:
            clip.fetch_tries += 1
            try:
                youtube.fetch_section(video, clip.file_start, clip.file_end, clip.folder / 'section.mkv', self._proxy,
                                      facts=facts, picture=youtube.section_picture(lines))
            except Failed as failure:
                clip.failure = failure.code
                continue
            clip.failure, clip.stage = None, None


def _keep_logs(scratch: Path, folder: Path) -> None:
    """What yt-dlp said stays with the run, on this server, when the working files go: why a download
    failed is written there and nowhere else (it names the video, so it never leaves the server)."""
    for log in sorted(scratch.rglob('yt-dlp.log')):
        try:
            if log.stat().st_size:
                part = '-'.join(log.relative_to(scratch).parts[:-1]) or 'facts'
                shutil.move(str(log), str(folder / f'yt-dlp-{part}.log'))
        except OSError:
            continue  # a log that cannot be kept is not the run's failure


def _video_findings(facts: youtube.Facts) -> dict[str, object]:
    """What the video offers, in numbers: never its words or its chapters' titles."""
    return {'seconds': round(facts.duration, 1), 'words': len(facts.words), 'chapters': len(facts.chapters),
            'replayCurve': bool(facts.heatmap), 'height': facts.height}


def _moment_findings(moments: list[pick.Moment]) -> list[dict[str, object]]:
    """The moments chosen, in the video's seconds, each with the score it was chosen by."""
    return [{'n': n, 'from': round(m.start, 1), 'to': round(m.end, 1), 'score': round(m.score, 3)}
            for n, m in enumerate(moments, start=1)]


def _keep_facts(clips: list[Clip], folder: Path, quality: str) -> None:
    """What each clip was made from stays with the run when the working files go (`_facts_of`). Without it a clip
    that looks wrong cannot be traced: run 21's early captions were measured from the finished clip, because nothing
    had kept where its section began."""
    try:
        (folder / FACTS_NAME).write_text(json.dumps(_facts_of(clips, quality), ensure_ascii=False), encoding='utf-8')
    except OSError:
        pass  # facts that cannot be kept are not the run's failure


def _facts_of(clips: list[Clip], quality: str) -> list[dict[str, object]]:
    """What each clip was made from, as far as the run has gone: where its moment and its section sat in the video,
    where the section's file began, what its presenter was found on, whether its voice was cleaned, what its check
    found, and where it was dropped. Numbers and plain words only, never a path or a word of the video. A stepped
    run's waits are woken with it after every stage that works on the clips."""
    return [{
        'n': clip.n,
        'quality': quality,
        'moment': [round(clip.moment.start, 3), round(clip.moment.end, 3)],
        'asked': [round(clip.file_start, 3), round(clip.file_end, 3)],
        'fetch_tries': clip.fetch_tries,
        'begins': clip.origin,
        'picture_from': clip.facts.get('picture_start'),
        'source': [clip.facts.get('width'), clip.facts.get('height'), clip.facts.get('fps')],
        'seconds': clip.plan.output_length if clip.plan else None,
        'tightened': clip.plan.tightened_seconds if clip.plan else None,
        'frame': clip.framing.get('mode'),
        'framed_on': clip.framed_on,
        'voice': None if clip.cleaned is None else 'cleaned' if clip.cleaned else 'as-recorded',
        'hook': clip.hook,
        'spelling': clip.spelling,
        'checks': clip.checks,
        'poster': {'at': clip.chosen.at, 'why': clip.chosen.why} if clip.chosen else None,
        'thumb': clip.thumb is not None,
        'dropped': {'stage': clip.stage, 'why': clip.failure} if clip.failure else None,
    } for clip in clips]


def _dress(work: Work, clips: list[Clip], out: Path, log: Path) -> None:
    """Set the words the store stage's ask hands (`{"thumbs": [{"n", "words", "band", "lettering"}]}`) on the scenes
    the workflow handed while the run was worked (ADR-167), and keep each kept clip's thumbnail beside it in `out`.
    A clip handed no words, or no scene, keeps its poster alone; one whose thumbnail cannot be set loses nothing
    else, and the run's log says why."""
    asked = work.handed('store').get('thumbs')
    for words in (thumb.words_of(item) for item in (asked if isinstance(asked, list) else [])[:thumb.MOST]):
        clip = next((clip for clip in clips if words and clip.n == words.n and clip.failure is None and clip.file), None)
        scene = work.handed_file(f'clip-{words.n}-scene') if words else None
        if words is None or clip is None or scene is None or clip.thumb is not None:
            continue
        try:
            thumb.dress(scene, out / f'clip-{clip.n}-thumb.jpg', words, folder=clip.folder, log=log)
        except (Failed, ValueError) as why:
            with open(log, 'a', encoding='utf-8') as lines:
                lines.write(f'clip {clip.n}: no thumbnail: {why}\n')
            continue
        clip.thumb = f'clip-{clip.n}-thumb.jpg'


def _lending(work: Work) -> Path | None:
    """Where the `words` stage lends from, when its ask said to lend (`{"lend": true}`); None when it did not."""
    return work.lent() if work.handed('words').get('lend') is True else None


def _lend(clip: Clip, lent: Path, log: Path) -> None:
    """Leave the clip's sound and its caption lines where its workflow reads them while the run is worked (ADR-166):
    the sound as the clip will join it, and each line with its number and its seconds on the clip's own clock, so
    a moment can be named by its lines. A sound that cannot be cut costs the clip its hook line and nothing else."""
    assert clip.plan is not None
    try:
        render.heard(clip.folder / 'src.mkv', lent / f'clip-{clip.n}-sound.ogg', clip.plan.intervals, log=log)
    except Failed:
        return
    said = captions.spoken(clip.n, clip.plan.output_length, clip.plan.events)
    (lent / f'clip-{clip.n}-words.json').write_text(json.dumps(said, ensure_ascii=False), encoding='utf-8')


def _ask_for_spelling(clip: Clip, spellings: Corrections, gateway: Gateway | None, lent: Path | None, log: Path) -> None:
    """Have the clip's captions looked over for misspelt words, from the sound it will be heard with: the one lent to
    the workflow, or one cut for this. The answer is read at the clip's render, minutes from now (`_spell`). A sound
    that cannot be cut costs the clip its correction and nothing else."""
    if gateway is None:
        return
    assert clip.plan is not None
    name = f'clip-{clip.n}-sound.ogg'
    heard = lent / name if lent is not None else clip.folder / name
    try:
        if lent is None:
            render.heard(clip.folder / 'src.mkv', heard, clip.plan.intervals, log=log)
        sound = heard.read_bytes()
    except (Failed, OSError):
        return
    spellings.ask(clip.n, gateway, sound, captions.spoken(clip.n, clip.plan.output_length, clip.plan.events))


def _spell(clip: Clip, spellings: Corrections) -> None:
    """Put the clip's captions right before they are burned, when its correction came back in time: the lines that
    changed keep the times and the place they were heard at."""
    right = spellings.of(clip.n)
    if right is None:
        return
    clip.spelling = {'corrected': right.corrected, 'refused': right.refused}
    if not right.texts:
        return
    assert clip.plan is not None
    events = captions.put_right(clip.plan.events, right.texts)
    clip.plan = replace(clip.plan, events=events, ass=captions.build_ass(events, length=clip.plan.output_length))
    (clip.folder / 'captions.ass').write_text(clip.plan.ass, encoding='utf-8')


def _handed_lines(handed: Mapping[str, object]) -> tuple[dict[int, tuple[str, str]], set[int]]:
    """The hook lines a render's ask handed it, by clip number, and the numbers handed something that is no line.
    Each line is read by itself (`hook.line_of`): one that cannot be read leaves its own clip without a line, and
    the others are drawn. A number given twice keeps its first line."""
    lines = handed.get('lines')
    read: dict[int, tuple[str, str]] = {}
    unread: set[int] = set()
    for asked in lines if isinstance(lines, list) else []:
        line = hook.line_of(asked)
        if line is not None:
            read.setdefault(line[0], line[1:])
        elif isinstance(asked, dict) and isinstance(asked.get('n'), int) and not isinstance(asked.get('n'), bool):
            unread.add(asked['n'])
    return read, unread - set(read)


def _words(clip: Clip, words: list[dict], log: Path, jobs: voice.Jobs, run_id: str, floor: float | None = None,
           lent: Path | None = None) -> None:
    """YouTube's words for this section, placed on its own clock, and the edit they make.

    A clip its run asked to last at least `floor` seconds is never made shorter: when tightening its long pauses
    would leave it under that, they stay as they were said, and a clip still under it is Failed('too-short').

    The section's file kept the video's timestamps, so its first one says which second of the video it begins at
    (`clock.origin`); `normalise` then starts the file's clock at zero, and a word spoken at second T of the video
    sits at T less that origin, to within a few milliseconds. A section whose clock cannot be read is dropped here.
    The section's sound is handed to the cleaner as soon as it is on that clock: its voice is needed back only at
    the render, minutes from now. With `lent`, the clip's sound and lines are left there for its workflow (`_lend`).
    """
    section, source = clip.folder / 'section.mkv', clip.folder / 'src.mkv'
    clip.origin = clock.origin(*media.span(section, log=log), clip.file_start, clip.file_end)
    media.normalise(section, source, log=log)
    clip.facts = media.probe(source, log=log)
    _ask_for_voice(clip, jobs, run_id, log)
    silences = media.silences(source, log=log)
    local = [w for w in youtube.words_in_section(words, clip.origin, clip.facts['duration']) if not SOUND_TAG.fullmatch(w['w'])]
    # The section's words are rounded to the millisecond; the moment's ends are rounded the same way, or a
    # subtraction's last digit could leave the first word a hair before the moment and drop it.
    first, last = timeline.words_for(round(clip.moment.start - clip.origin, 3), round(clip.moment.end - clip.origin, 3), local)
    edit = timeline.auto_edit(local, first, last)
    if clip.story:
        edit |= {'span': (round(clip.moment.start - clip.origin, 3), round(clip.moment.end - clip.origin, 3)),
                 'longest_pause': math.inf}
    clip.plan = timeline.plan_timeline(clip.facts, local, silences, edit)
    if floor is not None and clip.plan.output_length < floor:
        clip.plan = timeline.plan_timeline(clip.facts, local, silences, edit | {'longest_pause': math.inf})
        if clip.plan.output_length < floor:
            raise Failed('too-short')
    (clip.folder / 'captions.ass').write_text(clip.plan.ass, encoding='utf-8')
    if lent is not None:
        _lend(clip, lent, log)


def _ask_for_voice(clip: Clip, jobs: voice.Jobs, run_id: str, log: Path) -> None:
    """Leave the section's sound with the cleaner. Whatever goes wrong here costs the clip its cleaned voice and
    nothing else: it is then mastered from the section's own sound, and its checks say so."""
    if not jobs.open():
        return
    noisy = clip.folder / 'noisy.wav'
    try:
        voice.extract(clip.folder / 'src.mkv', noisy, log=log)
    except Failed:
        return
    name = f'{run_id}-{clip.n}'
    if jobs.ask(name, noisy):
        clip.voice_job = name


def _sound(clip: Clip, jobs: voice.Jobs, log: Path, ended: threading.Event, wait: float = voice.WAIT_SECONDS) -> Path:
    """The clip's sound, mastered ahead of its render: from its cleaned voice when the cleaner gave one back that
    sits on the section's clock, from the section's own sound otherwise. Done on the sound's own thread; a run
    that has ended while the voice was waited for gets nothing mastered. `wait` is how long its voice is waited
    for from when its sound was left (`voice.wait_for`)."""
    assert clip.plan is not None
    cleaned = _cleaned_voice(clip, jobs, ended, wait)
    if ended.is_set():
        raise Failed('interrupted')
    target = clip.folder / 'sound.wav'
    render.master(cleaned or clip.folder / 'src.mkv', target, clip.plan.intervals, one_channel=cleaned is not None, log=log)
    clip.cleaned = cleaned is not None
    return target


def _cleaned_voice(clip: Clip, jobs: voice.Jobs, ended: threading.Event, wait: float) -> Path | None:
    """The clip's cleaned voice, once the cleaner has answered and the answer sits on the section's clock."""
    if clip.voice_job is None:
        return None
    answered, target = clip.folder / 'cleaned.wav', clip.folder / 'voice.wav'
    try:
        if not jobs.collect(clip.voice_job, answered, wait, stop=ended):
            return None
        voice.accept(clip.folder / 'noisy.wav', answered, target)
    except Failed:
        return None
    finally:
        jobs.forget(clip.voice_job)
    return target


def _frame(clip: Clip, log: Path) -> None:
    """Where the picture is cropped. The presenter is looked for on the clip's small copy, the same stretch of the
    same video in a file of its own, whose clock starts where its own first packet fell. A small copy that cannot
    be read, or shows no presenter, decides nothing: the section itself is then looked at, as it always was, and a
    section without one either is framed on its scene (`framing.plan`)."""
    assert clip.plan is not None and clip.origin is not None
    start, end, width, height = clip.plan.start, clip.plan.end, clip.facts['width'], clip.facts['height']
    if clip.small is not None:
        try:
            shift = clip.origin - clock.origin(*media.span(clip.small, log=log), clip.file_start, clip.file_end)
            on_zero = clip.small.with_name('src.mkv')
            media.normalise(clip.small, on_zero, sound=False, log=log)
            found = framing.plan(on_zero, start + shift, end + shift, width, height, clip.folder, log=log)
            if found['mode'] != 'scene':
                clip.framing, clip.framed_on = found, 'small-copy'
                return
        except Failed:
            pass
    clip.framing = framing.plan(clip.folder / 'src.mkv', start, end, width, height, clip.folder, log=log)
    clip.framed_on = 'section'


def _layout(clip: Clip) -> str:
    """The clips' one layout, or the panel its framing gave a scene wider than a clip."""
    return 'panel' if 'panel' in clip.framing else LAYOUT


def _small_copy(clip: Clip) -> Path:
    return clip.folder / f'clip-{clip.n}-preview.mp4'


def _render(clip: Clip, at: Progress, log: Path, sound: Future[Path], handed: Mapping[str, object] | None = None) -> None:
    """The clip and its small copy, made in its own working folder: a render that stops partway leaves its half
    there, never in `out`. Its sound was mastered ahead of it; a sound that could not be drops the clip here.
    A hook line its stage was `handed` for it is drawn in the same encode, for the clip's whole length."""
    assert clip.plan is not None
    target = clip.folder / f'clip-{clip.n}.mp4'
    lines, unread = _handed_lines(handed or {})
    drawn = None
    if clip.n in lines:
        drawn = clip.folder / 'hook.ass'
        drawn.write_text(hook.hook_ass(*lines[clip.n], float(clip.plan.output_length)), encoding='utf-8')
    render.render(clip.folder / 'src.mkv', target, _layout(clip), clip.framing, clip.plan.intervals, clip.folder / 'captions.ass',
                  clip.folder, [], sound=sound.result(), preview=_small_copy(clip), progress=at, log=log,
                  hdr=clip.facts.get('hdr') if clip.facts else None, hook=drawn)
    clip.file = target
    clip.hook = 'drawn' if drawn is not None else 'unread' if clip.n in unread else None


def _inspect(clip: Clip, out: Path, log: Path, lent: Path | None = None) -> None:
    """The clip's check, then its poster, taken at the moment its presenter looks best (`poster.py`), chosen on
    the frames the check's own decode left. The picture is looked at in the clip's small copy when its encode
    wrote one. Only a clip that passed, and has its poster, is moved into `out`, the clip itself last: a clip
    found there is whole. With `lent`, the same moment is lent to its workflow's painter (`_lend_frame`), but for a
    scene: the painter is told to keep the speaker large, and a picture with nobody in it has none to keep. That
    clip's poster stands."""
    assert clip.file is not None
    preview = _small_copy(clip)
    small = preview if preview.is_file() and preview.stat().st_size > 0 else None
    frames = clip.folder / poster.FRAMES
    try:
        clip.measured = inspect.measure(clip.file, checked=small, frames=frames, log=log)
        clip.checks = inspect.verdict(clip.measured) + ([] if clip.cleaned else [VOICE_AS_RECORDED])
        fatal = sorted(FATAL_CHECKS.intersection(clip.checks))
        if fatal:
            raise Failed(fatal[0])
        clip.chosen = poster.choose(sorted(frames.glob('*.jpg')), float(clip.measured['duration']), log=log)
    finally:
        shutil.rmtree(frames, ignore_errors=True)  # a clip's frames are a few megabytes, and its folder lives to the run's end
    still = clip.folder / f'clip-{clip.n}.jpg'
    poster.take(clip.file, clip.chosen.at, still, log=log)
    if not still.is_file() or still.stat().st_size == 0:
        raise Failed('no-picture')  # ffmpeg found no frame to make it from, and said nothing went wrong
    os.replace(still, out / still.name)
    if lent is not None and clip.framing.get('mode') != 'scene':
        _lend_frame(clip, lent, log)
    if small is not None:
        os.replace(small, out / small.name)
        clip.preview = small.name
    os.replace(clip.file, out / clip.file.name)
    clip.file = out / clip.file.name


def _lend_frame(clip: Clip, lent: Path, log: Path) -> None:
    """The poster's moment as its workflow's painter is lent it (`clip-<n>-frame.jpg`, ADR-167): the clip's picture
    at that moment, framed as the clip frames it, made again from its section without the captions and the hook line
    the clip burns in, for a painter shown a letter may paint it. Made beside the clip and lent whole; a frame that
    cannot be made costs the clip its thumbnail alone, and the workflow then paints nothing for it."""
    assert clip.plan is not None and clip.chosen is not None and clip.framing is not None
    made, at = clip.folder / 'frame.jpg', clip.chosen.at
    try:
        render.still(clip.folder / 'src.mkv', made, LAYOUT, clip.framing, edl.to_source_time(at, clip.plan.intervals), at, None,
                     log=log, hdr=clip.facts.get('hdr') if clip.facts else None)
    except Failed:
        return
    if made.is_file() and made.stat().st_size > 0:
        os.replace(made, lent / f'clip-{clip.n}-frame.jpg')


def _result(clips: list[Clip], made: str) -> dict[str, object]:
    """What the workflow is woken with: what the run made (`clips` or `stories`, so a caller can tell a server that
    does not make stories yet by the word missing) and the clips by number and name, never a path or a word of
    the video."""
    kept = [clip for clip in clips if clip.failure is None and clip.file is not None]
    return {
        'format': made,
        'clips': [{
            'n': clip.n,
            'file': clip.file.name,
            'poster': f'clip-{clip.n}.jpg',
            'poster_at': round(clip.chosen.at, 1) if clip.chosen else None,
            'preview': clip.preview,
            'seconds': round(float(clip.plan.output_length), 1) if clip.plan else None,
            'bytes': clip.file.stat().st_size,
            'from': round(clip.moment.start, 1),
            'to': round(clip.moment.end, 1),
            'hook': clip.hook == 'drawn',
            'thumb': clip.thumb,
            'checks': clip.checks,
        } for clip in kept],
        'dropped': [{'n': clip.n, 'stage': clip.stage, 'why': clip.failure} for clip in clips if clip.failure],
    }

"""Clips: one YouTube link in, vertical captioned clips out. The content-repost template's real run.

The owner's first try (2026-11-13): YouTube's own Arabic captions as they are, the moments chosen from
YouTube's "most replayed" curve, the `follow` frame, and the finished clips kept on this server. Every
step comes from the content-repost prototype, whose clips he has seen.

Each stage works through every clip before the next stage starts, so the bar moves one step at a time.
A clip that fails a step is dropped and the others go on; the run fails only when no clip is left, with
the plain word of the last failure. A clip is made among the working files and moved to the run's `out`
folder, with its poster, only once its check has passed: `out` holds the kept clips and nothing else. Working
files go when the run ends; the finished clips stay, and with them `clips.json`: what each clip was made from,
in numbers and plain words, for whoever reads the server after a clip looks wrong.
"""
from __future__ import annotations

import json
import os
import re
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Mapping

from ..clips import clock, framing, inspect, media, pick, render, timeline, youtube
from ..progress import Stage
from ..runs import OUT, WORK, Failed, Work

DEFAULT_COUNT, MOST_CLIPS = 3, 5
SHORTEST_SECONDS, LONGEST_SECONDS = 60.0, 90.0
LONGEST_LINK = 300
SECTION_LEAD_SECONDS = 6.0  # a section's picture can start a few seconds after its sound (the prototype's lesson 5)
SECTION_TAIL_SECONDS = 2.0
FACTS_NAME = 'clips.json'
LAYOUT = 'follow'
POSTER_AT_SECONDS = 1.0
POSTER_WIDTH = 540
SOUND_TAG = re.compile(r'\[[^\]]*\]')
"""YouTube's captions name a sound in brackets ([موسيقى], [تصفيق]): a caption shows what is said, not that."""
FATAL_CHECKS = frozenset({'no-sound', 'too-short', 'black-picture'})
"""What `inspect` finds that drops a clip. The other findings travel with the clip for the owner to judge."""

EXPECTED_ONCE = {'fetch-info': 20.0, 'pick': 2.0, 'store': 3.0}
EXPECTED_PER_CLIP = {'fetch': 60.0, 'words': 15.0, 'frame': 150.0, 'render': 330.0, 'inspect': 25.0}
"""Seconds on customer zero's server (6 cores, 2017 design), as the prototype measured a 4K section of about
85 s: the face pass about 2.5 minutes, the render 4 to 6.5 minutes."""
STAGES = ('fetch-info', 'pick', 'fetch', 'words', 'frame', 'render', 'inspect', 'store')

Progress = Callable[[float], None]


@dataclass
class Clip:
    """One clip as it goes through the stages."""
    n: int
    moment: pick.Moment
    folder: Path
    failure: str | None = None
    stage: str | None = None
    file_start: float = 0.0
    """Where its section was asked to start and to end, in the video's seconds."""
    file_end: float = 0.0
    origin: float | None = None
    """The second of the video its section's file begins at (`clock.origin`); None until the file is read."""
    facts: dict = field(default_factory=dict)
    plan: timeline.Timeline | None = None
    framing: dict = field(default_factory=dict)
    file: Path | None = None
    measured: dict = field(default_factory=dict)
    checks: list[str] = field(default_factory=list)


def _count(given: Mapping[str, object]) -> int:
    value = given.get('count', DEFAULT_COUNT)
    return value if isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= MOST_CLIPS else DEFAULT_COUNT


def _link(given: Mapping[str, object]) -> str:
    value = given.get('link')
    if not isinstance(value, str) or not 0 < len(value) <= LONGEST_LINK:
        raise Failed('bad-link')
    return value


def _each(work: Work, stage_id: str, clips: list[Clip], step: Callable[[Clip, Progress], None]) -> None:
    """Do one stage for every clip still standing. A clip that fails is dropped; none left fails the stage."""
    with work.stage(stage_id):
        alive = [clip for clip in clips if clip.failure is None]
        for index, clip in enumerate(alive):
            def progress(fraction: float, index: int = index) -> None:
                work.at((index + min(1.0, max(0.0, fraction))) / len(alive))
            try:
                step(clip, progress)
            except Failed as failure:
                clip.failure, clip.stage = failure.code, stage_id
            progress(1.0)
        if alive and all(clip.failure for clip in alive):
            raise Failed(alive[-1].failure or 'no-clips')


class Clips:
    """The clips kind, made with the address this server reaches YouTube through."""

    def __init__(self, proxy: str) -> None:
        self._proxy = proxy

    def plan(self, given: Mapping[str, object], measured: Mapping[str, object]) -> list[Stage]:
        count = _count(given)
        return [Stage(id=name, expected=EXPECTED_ONCE.get(name, EXPECTED_PER_CLIP.get(name, 0.0) * count)) for name in STAGES]

    def do(self, work: Work) -> dict[str, object]:
        scratch, out, log = work.folder / WORK, work.folder / OUT, work.folder / 'tools.log'
        scratch.mkdir(parents=True, exist_ok=True)
        out.mkdir(parents=True, exist_ok=True)
        clips: list[Clip] = []
        try:
            with work.stage('fetch-info'):
                video = youtube.video_id(_link(work.given))
                facts = youtube.fetch_facts(video, scratch, self._proxy)
            with work.stage('pick'):
                moments = pick.pick(facts.words, facts.heatmap, facts.duration, count=_count(work.given),
                                    shortest=SHORTEST_SECONDS, longest=LONGEST_SECONDS)
            clips = [Clip(n=i + 1, moment=m, folder=scratch / f'clip-{i + 1}') for i, m in enumerate(moments)]
            _each(work, 'fetch', clips, lambda clip, at: self._fetch(video, clip, facts.duration, youtube.facts_file(scratch)))
            _each(work, 'words', clips, lambda clip, at: _words(clip, facts.words, log))
            _each(work, 'frame', clips, lambda clip, at: _frame(clip, log))
            _each(work, 'render', clips, lambda clip, at: _render(clip, at, log))
            _each(work, 'inspect', clips, lambda clip, at: _inspect(clip, out, log))
            with work.stage('store'):
                return _result(clips)
        finally:
            _keep_logs(scratch, work.folder)
            _keep_facts(clips, work.folder)
            shutil.rmtree(scratch, ignore_errors=True)

    def _fetch(self, video: str, clip: Clip, duration: float, facts: Path) -> None:
        clip.folder.mkdir(parents=True, exist_ok=True)
        clip.file_start = max(0.0, clip.moment.start - SECTION_LEAD_SECONDS)
        clip.file_end = min(duration, clip.moment.end + SECTION_TAIL_SECONDS)
        youtube.fetch_section(video, clip.file_start, clip.file_end, clip.folder / 'section.mkv', self._proxy, facts=facts)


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


def _keep_facts(clips: list[Clip], folder: Path) -> None:
    """What each clip was made from stays with the run when the working files go: where its moment and its section
    sat in the video, where the section's file began, how its picture was framed and what its check found. Numbers
    and plain words only, never a path or a word of the video. Without it a clip that looks wrong cannot be traced:
    run 21's early captions were measured from the finished clip, because nothing had kept where its section began."""
    kept = [{
        'n': clip.n,
        'moment': [round(clip.moment.start, 3), round(clip.moment.end, 3)],
        'asked': [round(clip.file_start, 3), round(clip.file_end, 3)],
        'begins': clip.origin,
        'picture_from': clip.facts.get('picture_start'),
        'seconds': clip.plan.output_length if clip.plan else None,
        'tightened': clip.plan.tightened_seconds if clip.plan else None,
        'frame': clip.framing.get('mode'),
        'checks': clip.checks,
        'dropped': {'stage': clip.stage, 'why': clip.failure} if clip.failure else None,
    } for clip in clips]
    try:
        (folder / FACTS_NAME).write_text(json.dumps(kept, ensure_ascii=False), encoding='utf-8')
    except OSError:
        pass  # facts that cannot be kept are not the run's failure


def _words(clip: Clip, words: list[dict], log: Path) -> None:
    """YouTube's words for this section, placed on its own clock, and the edit they make.

    The section's file kept the video's timestamps, so its first one says which second of the video it begins at
    (`clock.origin`); `normalise` then starts the file's clock at zero, and a word spoken at second T of the video
    sits at T less that origin, to within a few milliseconds. A section whose clock cannot be read is dropped here.
    """
    section, source = clip.folder / 'section.mkv', clip.folder / 'src.mkv'
    clip.origin = clock.origin(*media.span(section, log=log), clip.file_start, clip.file_end)
    media.normalise(section, source, log=log)
    clip.facts = media.probe(source, log=log)
    silences = media.silences(source, log=log)
    local = [w for w in youtube.words_in_section(words, clip.origin, clip.facts['duration']) if not SOUND_TAG.fullmatch(w['w'])]
    # The section's words are rounded to the millisecond; the moment's ends are rounded the same way, or a
    # subtraction's last digit could leave the first word a hair before the moment and drop it.
    first, last = timeline.words_for(round(clip.moment.start - clip.origin, 3), round(clip.moment.end - clip.origin, 3), local)
    clip.plan = timeline.plan_timeline(clip.facts, local, silences, timeline.auto_edit(local, first, last))
    (clip.folder / 'captions.ass').write_text(clip.plan.ass, encoding='utf-8')


def _frame(clip: Clip, log: Path) -> None:
    assert clip.plan is not None
    clip.framing = framing.plan(clip.folder / 'src.mkv', clip.plan.start, clip.plan.end,
                                clip.facts['width'], clip.facts['height'], clip.folder, log=log)


def _render(clip: Clip, at: Progress, log: Path) -> None:
    """The clip, made in its own working folder: a render that stops partway leaves its half there, never in `out`."""
    assert clip.plan is not None
    target = clip.folder / f'clip-{clip.n}.mp4'
    render.render(clip.folder / 'src.mkv', target, LAYOUT, clip.framing, clip.plan.intervals,
                  clip.folder / 'captions.ass', clip.folder, [], progress=at, log=log)
    clip.file = target


def _inspect(clip: Clip, out: Path, log: Path) -> None:
    """The clip's check, then its poster; only a clip that passed, and has its poster, is moved into `out` with it."""
    assert clip.file is not None
    clip.measured = inspect.measure(clip.file, log=log)
    clip.checks = inspect.verdict(clip.measured)
    fatal = sorted(FATAL_CHECKS.intersection(clip.checks))
    if fatal:
        raise Failed(fatal[0])
    poster = clip.folder / f'clip-{clip.n}.jpg'
    media.run(media.FFMPEG + ['-ss', f'{POSTER_AT_SECONDS:.1f}', '-i', str(clip.file), '-frames:v', '1',
                              '-vf', f'scale={POSTER_WIDTH}:-2', '-q:v', '3', str(poster)], log=log)
    if not poster.is_file() or poster.stat().st_size == 0:
        raise Failed('no-picture')  # ffmpeg found no frame to make it from, and said nothing went wrong
    os.replace(poster, out / poster.name)
    os.replace(clip.file, out / clip.file.name)
    clip.file = out / clip.file.name


def _result(clips: list[Clip]) -> dict[str, object]:
    """What the workflow is woken with: the clips by number and name, never a path or a word of the video."""
    kept = [clip for clip in clips if clip.failure is None and clip.file is not None]
    return {
        'clips': [{
            'n': clip.n,
            'file': clip.file.name,
            'poster': f'clip-{clip.n}.jpg',
            'seconds': round(float(clip.plan.output_length), 1) if clip.plan else None,
            'bytes': clip.file.stat().st_size,
            'from': round(clip.moment.start, 1),
            'to': round(clip.moment.end, 1),
            'checks': clip.checks,
        } for clip in kept],
        'dropped': [{'n': clip.n, 'stage': clip.stage, 'why': clip.failure} for clip in clips if clip.failure],
    }

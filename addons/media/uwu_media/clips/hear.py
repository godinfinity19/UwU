"""The owner's file heard in chunks (ADR-173, plan section 5.6): a YouTube video on its owner's file has no captions
to read, so its words come from the transcription gateway, a chunk of its sound at a time.

The sound is cut every CHUNK_SECONDS, each chunk reaching OVERLAP_SECONDS into its neighbours, so a word said across a
cut is heard whole in one of them. Each chunk is one channel at CHUNK_RATE, as MP3, the form Cloudflare's own example
sends the recogniser (developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo, read 2026-12-20). A chunk's
words come back on its own clock; `stitch` moves them onto the video's, and keeps each word once. Two chunks hear a
word near a cut a few hundredths apart, so the border between them is put where neither hears one (`_border`). Words
are {t0, t1, w}, as `youtube.Facts.words` are, so every stage after reads them as it reads captions. They are the
video's own text: they stay on this server and never go into a run's result.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping

from . import media
from ..runs import Failed

CHUNK_SECONDS = 600.0
OVERLAP_SECONDS = 2.0
CHUNK_RATE = 16_000
CHUNK_BITS = 32_000
CHUNK_MOST_BYTES = 4 * 1024 * 1024
"""What the gateway takes of a chunk's sound (`engine-model/answer.ts` SOUND_MAX_BYTES): ten minutes and four
seconds at CHUNK_BITS are about 2.4 MB."""
MOST_WORDS_A_CHUNK = 20_000
"""Far more words than ten minutes of anyone's speech hold, at about 150 a minute."""
LONGEST_WORD = 200


@dataclass(frozen=True)
class Chunk:
    """One stretch of the sound, in video seconds: where it is cut (`start`, `end`), and the span whose words it keeps."""

    n: int
    start: float
    end: float
    keep_from: float
    keep_to: float

    @property
    def name(self) -> str:
        return f'hear-{self.n}.mp3'


def chunks_of(duration: float) -> list[Chunk]:
    """Where a file of `duration` seconds is cut; Failed('no-clock') for a length that is not one."""
    if not math.isfinite(duration) or duration <= 0:
        raise Failed('no-clock')
    count = max(1, math.ceil(duration / CHUNK_SECONDS))
    chunks = []
    for i in range(count):
        keep_from = i * CHUNK_SECONDS
        keep_to = math.inf if i == count - 1 else (i + 1) * CHUNK_SECONDS
        chunks.append(Chunk(n=i + 1, start=max(0.0, keep_from - OVERLAP_SECONDS),
                            end=min(duration, keep_from + CHUNK_SECONDS + OVERLAP_SECONDS), keep_from=keep_from, keep_to=keep_to))
    return chunks


def cut(file: Path, folder: Path, chunks: list[Chunk], *, log: Path) -> list[Path]:
    """Each chunk's sound, one channel at CHUNK_RATE as MP3, written into `folder` under its own name."""
    folder.mkdir(parents=True, exist_ok=True)
    made = []
    for chunk in chunks:
        target = folder / chunk.name
        media.run([*media.FFMPEG, '-ss', f'{chunk.start:.3f}', '-t', f'{chunk.end - chunk.start:.3f}', '-i', str(file),
                   '-vn', '-ac', '1', '-ar', str(CHUNK_RATE), '-c:a', 'libmp3lame', '-b:a', str(CHUNK_BITS), '-f', 'mp3',
                   str(target)], log=log, timeout=media.limit(chunk.end - chunk.start))
        made.append(target)
    return made


def _time(value: object, longest: float) -> float | None:
    is_number = isinstance(value, (int, float)) and not isinstance(value, bool)
    return float(value) if is_number and 0 <= value <= longest else None


def _words_of(answer: object, chunk: Chunk) -> list[dict]:
    """A chunk's answer as {t0, t1, w} on its own clock; Failed('no-transcript') for anything that is not words."""
    words = answer.get('words') if isinstance(answer, Mapping) else None
    if not isinstance(words, list) or len(words) > MOST_WORDS_A_CHUNK:
        raise Failed('no-transcript')
    longest = chunk.end - chunk.start + OVERLAP_SECONDS
    read = []
    for word in words:
        said = word.get('w') if isinstance(word, Mapping) else None
        t0 = _time(word.get('t0'), longest) if isinstance(word, Mapping) else None
        t1 = _time(word.get('t1'), longest) if isinstance(word, Mapping) else None
        if not isinstance(said, str) or len(said) > LONGEST_WORD or t0 is None or t1 is None or t1 < t0:
            raise Failed('no-transcript')
        read.append({'t0': t0, 't1': t1, 'w': said})
    return read


def _border(cut_at: float, words: list[dict]) -> float:
    """Where one chunk's words end and the next's begin, for a cut at `cut_at`: the middle of the widest gap between the
    words both heard, inside the OVERLAP_SECONDS around the cut, which both chunks hold whole. Words that touch all
    through it leave no silence, and the border is then between two of them."""
    low, high = cut_at - OVERLAP_SECONDS / 2, cut_at + OVERLAP_SECONDS / 2
    reached, widest, border = low, -math.inf, cut_at
    for word in sorted((w for w in words if w['t1'] > low and w['t0'] < high), key=lambda w: w['t0']):
        if word['t0'] - reached > widest:
            widest, border = word['t0'] - reached, (reached + word['t0']) / 2
        reached = max(reached, word['t1'])
    return (reached + high) / 2 if high - reached > widest else border


def stitch(chunks: list[Chunk], heard: Mapping[int, object]) -> list[dict]:
    """Every chunk's words on the video's clock, each kept once, in order; Failed('no-transcript') when a chunk was not
    heard or its answer is not words."""
    placed = []
    for chunk in chunks:
        if chunk.n not in heard:
            raise Failed('no-transcript')
        placed.append([{'t0': round(chunk.start + word['t0'], 3), 't1': round(chunk.start + word['t1'], 3), 'w': word['w'].strip()}
                       for word in _words_of(heard[chunk.n], chunk) if word['w'].strip()])
    borders = [_border(chunk.keep_to, before + after) for chunk, before, after in zip(chunks, placed, placed[1:])]
    words = [word for low, high, own in zip([0.0, *borders], [*borders, math.inf], placed) for word in own
             if low <= (word['t0'] + word['t1']) / 2 < high]
    return sorted(words, key=lambda word: word['t0'])

"""George's VO for CHANNELS: three takes per block on eleven_v4, each checked by speech recognition.

The take that says every word (and nothing else) with the most natural pace is picked; every take is
kept with a sidecar so the owner can choose by ear. Usage: python vo.py <work_dir>/vo
The picks the cut uses are copied into ./audio/vo by hand, so a new run never replaces them.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
from eleven import post  # noqa: E402

GEORGE = "JBFqnCBsd6RMkjVDRZzb"
BLOCKS = [
    ("b1", "[warm, intimate narration, unhurried] Long before machines, someone carved a channel in clay... so the water would find its own way."),
    ("b2", "[warm, gently] Every life still runs on channels."),
    ("b3", "[light, rhythmic, a smile in the voice] Medicine, at eight. Bread, before dawn. The next patient, on time. A field, never thirsty. Every guest, answered."),
    ("b4", "[slower, quiet, a simple truth] You were never meant to carry the water."),
    ("b5", "[warmer, rising, certain] You were meant to shape where it goes."),
    ("b6", "[plain, warm, reassuring] Tell us what repeats in your life. We'll shape it with you."),
    ("b7", "[calm, confident] Then watch every drop, from one calm place."),
    ("b8", "[warm, unhurried, a small smile] Oo-woo-mate. Control the Eco."),
]
SEEDS = [101, 202, 303]


def spoken(text):
    """The words the listener should hear: tags removed, brand spelling normalised."""
    text = re.sub(r"\[[^\]]*\]", "", text).replace("Oo-woo-mate", "UwU mate")
    return re.findall(r"[a-z']+", text.lower())


def load16k(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", "16000", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32)


def generate(text, seed, prev_text, next_text, out):
    body = {"text": text, "model_id": "eleven_v4", "seed": seed,
            "voice_settings": {"stability": 0.45, "similarity_boost": 0.8}}
    if prev_text:
        body["previous_text"] = prev_text
    if next_text:
        body["next_text"] = next_text
    status, cost = post(f"/text-to-speech/{GEORGE}?output_format=mp3_44100_192", body, out)
    if status != 200:
        raise RuntimeError(f"{out.name}: HTTP {status}, {out.read_bytes()[:200]!r}")
    return cost


def main(out_dir):
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    model = WhisperModel("small", device="cpu", compute_type="int8")
    plain = [re.sub(r"\[[^\]]*\]\s*", "", t) for _, t in BLOCKS]
    report, credits = {}, 0
    for i, (key, text) in enumerate(BLOCKS):
        takes = []
        for seed in SEEDS:
            path = out / f"{key}_s{seed}.mp3"
            credits += generate(text, seed, plain[i - 1] if i else None, plain[i + 1] if i + 1 < len(plain) else None, path)
            segs, _ = model.transcribe(load16k(path), language="en", word_timestamps=True, initial_prompt="UwU mate. Control the Eco.")
            words = [w for s in segs for w in s.words]
            heard = re.findall(r"[a-z']+", " ".join(w.word for w in words).lower())
            exact = heard == spoken(text)
            first, last = (words[0].start, words[-1].end) if words else (0, 0)
            takes.append({"file": path.name, "seed": seed, "exact": exact, "heard": " ".join(heard),
                          "speech_s": round(last - first, 2), "lead_s": round(first, 2),
                          "words": [(w.word.strip(), round(w.start, 2), round(w.end, 2)) for w in words]})
        ok = [t for t in takes if t["exact"]] or takes
        median = float(np.median([t["speech_s"] for t in ok]))
        pick = min(ok, key=lambda t: abs(t["speech_s"] - median))
        report[key] = {"text": text, "pick": pick["file"], "takes": takes}
        print(f"{key}: pick {pick['file']} ({pick['speech_s']} s) | exact {[t['exact'] for t in takes]}")
    (out / "vo_report.json").write_text(json.dumps(report, indent=1, ensure_ascii=False))
    print("credits", credits)


if __name__ == "__main__":
    main(sys.argv[1])

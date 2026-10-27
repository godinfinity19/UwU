"""CHANNELS' score, composed by Eleven Music from a composition plan whose sections end on the cut's
own beats (music_plan.json: Intro 11.167 s, Verse 10.750, Break 3.791 on "carry the water", Rise
12.000, Resolve 8.292 under the end card).

    python music.py <work_dir>/music [seed ...]      default seeds 11 and 22 (11 is in the cut)

Eleven Music on a self-serve plan is licensed for online use, not for a TV or radio master; a
broadcast cut needs an Enterprise licence or another score.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
from eleven import post  # noqa: E402

PLAN = Path(__file__).resolve().parent / "music_plan.json"


def main(out_dir, seeds):
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    plan = json.loads(PLAN.read_text())
    for seed in seeds:
        body = {"composition_plan": plan, "model_id": "music_v2_5", "seed": seed}
        for fmt in ("mp3_48000_192", "mp3_44100_128"):   # the first needs a plan that allows it
            status, _ = post(f"/music?output_format={fmt}", body, out / f"score_s{seed}.mp3", timeout_s=400)
            print(f"seed {seed} {fmt}: HTTP {status}")
            if status == 200:
                break


if __name__ == "__main__":
    main(sys.argv[1], [int(s) for s in sys.argv[2:]] or [11, 22])

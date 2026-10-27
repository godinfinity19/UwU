"""Renders every pass CHANNELS needs, one Blender session per shot (persistent data across a
shot's passes), building the scene first when the work folder has none.

    python render_all.py <work_dir> [--blender PATH] [--gpu] [--samples N] [--only s01,s09]

Plates land in <work_dir>/renders with one log per shot. Without --samples the sandbox's CPU
budget is used (28 lit, 20 unlit, 24 for the god's-eye plates); a GPU final takes --samples 256.
"""
import argparse
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
JOBS = [
    ("s01", "lit,unlit,flow"), ("s02", "lit,unlit,flow"), ("s03", "lit,unlit,flow"), ("s04", "lit,unlit,flow"),
    ("s05", "lit,unlit,flow"), ("s06", "lit,unlit,flow"), ("s07", "lit,unlit,flow"), ("s08", "lit,unlit,flow"),
    ("s09", "lit"), ("s10", "before,after_unlit,after_lit,flow"),
    ("s13a", "lit"), ("s13b", "lit"), ("s13c", "lit,mask"),
]


def find_blender(given):
    blender = given or os.environ.get("BLENDER") or shutil.which("blender")
    if not blender:
        sys.exit("Blender not found: pass --blender or set BLENDER")
    return blender


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("work")
    ap.add_argument("--blender")
    ap.add_argument("--gpu", action="store_true")
    ap.add_argument("--samples", type=int)
    ap.add_argument("--only")
    args = ap.parse_args()
    blender, work = find_blender(args.blender), Path(args.work).resolve()
    renders, scene = work / "renders", work / "channels.blend"
    renders.mkdir(parents=True, exist_ok=True)
    world = str(HERE / "world.py")
    if not scene.exists():
        subprocess.run([blender, "-b", "--factory-startup", "-P", world, "--", "build", str(scene)], check=True)
    only = set(args.only.split(",")) if args.only else None
    for shot, passes in JOBS:
        if only and shot not in only:
            continue
        cmd = [blender, "-b", str(scene), "-P", world, "--", "render", shot, passes, str(renders)]
        cmd += (["--gpu"] if args.gpu else []) + (["--samples", str(args.samples)] if args.samples else [])
        start = time.time()
        with open(renders / f"{shot}.log", "w") as log:
            code = subprocess.run(cmd, stdout=log, stderr=subprocess.STDOUT).returncode
        print(f"{shot} {passes}: {'done' if code == 0 else f'FAILED ({code})'} in {time.time() - start:.0f} s")
        if code:
            sys.exit(f"see {renders / f'{shot}.log'}")


if __name__ == "__main__":
    main()

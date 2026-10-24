"""Build the factory headless and render it, or save it as a .blend.

    blender -b --factory-startup -P render.py -- still    --out hero.png [--mood white] [--engine CYCLES] [--size 2400] [--samples 256] [--frame 0]
    blender -b --factory-startup -P render.py -- frames   --out checks/  --frames 0,168,240,510 [--size 900]
    blender -b --factory-startup -P render.py -- sequence --out frames/  [--mood white] [--size 1120] [--first 0] [--last 720]
    blender -b --factory-startup -P render.py -- views    --out views/   [--mood white] [--size 1200]
    blender -b --factory-startup -P render.py -- blend    --out UwUMat9_Automation_Factory.blend

A sequence folder gets `manifest.json`: fps, frame range, size, engine and the
sha256 of every source the frames were made from (`encode.mjs` stamps them, and
`still.test.ts` fails when a source changes after the render; ISSUES ME-36).
Frame `--last 720` is the validation frame: it must equal frame 0 and is never encoded.
"""

import argparse
import hashlib
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
APP = HERE.parent.parent
sys.path.insert(0, str(HERE))
from run import fresh  # noqa: E402  (needs this folder on sys.path first)

def sources(mood: str) -> list[Path]:
    """What a render in `mood` is made from: the build, its entry points, the traced logo and that mood's file only."""
    shared = [*(HERE / "factory").glob("*.py"), HERE / "logo_outline.json", HERE / "render.py", HERE / "run.py"]
    return sorted([*shared, HERE / "factory" / "moods" / f"{mood}.json"])
VIEWS = {  # orthographic reference views of the same scene: direction from the target towards the eye
    "front": (0.0, -1.0, 0.0), "side": (1.0, 0.0, 0.0), "back": (0.0, 1.0, 0.0), "top": (0.0, 0.0, 1.0),
    "three_quarter": (0.8, -1.0, 0.7),
}


def source_hashes(mood: str) -> dict:
    """sha256 of each source's text with CRLF as LF, keyed by its path from app/ (still.test.ts reads the same way)."""
    hashes = {}
    for path in sources(mood):
        text = path.read_bytes().decode("utf-8").replace("\r\n", "\n")
        hashes[path.relative_to(APP).as_posix()] = hashlib.sha256(text.encode("utf-8")).hexdigest()
    return hashes


def _args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(prog="render.py")
    parser.add_argument("mode", choices=("still", "frames", "sequence", "views", "blend"))
    parser.add_argument("--frames", default="0")
    parser.add_argument("--out", required=True)
    parser.add_argument("--mood", default="white", choices=("white", "dark"))
    parser.add_argument("--engine", default="BLENDER_EEVEE")
    parser.add_argument("--size", type=int, default=None)
    parser.add_argument("--samples", type=int, default=64)
    parser.add_argument("--frame", type=int, default=0)
    parser.add_argument("--first", type=int, default=0)
    parser.add_argument("--last", type=int, default=720)
    return parser.parse_args(argv)


def _still(scene, out: str, frame: int) -> None:
    scene.frame_set(frame)
    scene.render.filepath = str(Path(out).resolve())
    bpy.ops.render.render(write_still=True)


def _sequence(scene, args, report) -> None:
    out = Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    scene.frame_start, scene.frame_end = args.first, args.last
    scene.render.filepath = str(out / "frame_####")
    bpy.ops.render.render(animation=True)
    fps = scene.render.fps
    manifest = {"fps": fps, "frame_first": args.first, "frame_last": args.last - 1, "validation_frame": args.last,
                "size": scene.render.resolution_x, "mood": args.mood, "engine": report["engine"], "samples": args.samples,
                "blender": bpy.app.version_string, "sources": source_hashes(args.mood)}
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


def _views(scene, out: str) -> None:
    """The same meshes from front, side, back, top and three-quarter: the brief's proof that every angle is one model."""
    folder = Path(out).resolve()
    folder.mkdir(parents=True, exist_ok=True)
    camera = scene.camera
    target = Vector((0.0, -1.6, 1.6))
    for name, direction in VIEWS.items():
        eye = Vector(direction).normalized()
        camera.location = target + eye * 40.0
        camera.rotation_euler = (-eye).to_track_quat("-Z", "Y" if name != "top" else "Y").to_euler()
        camera.data.ortho_scale = 12.5
        _still(scene, str(folder / f"factory-{name}.png"), 0)


def main() -> None:
    args = _args()
    build = fresh()
    size = args.size or (build.C.HERO_SIZE if args.mode == "still" else build.C.SEQUENCE_SIZE)
    report = build.build(mood=args.mood, engine=args.engine, size=size, samples=args.samples)
    scene = bpy.data.scenes[build.C.SCENE_NAME]
    # the render operator re-evaluates animation only for the window's scene: rendering another one
    # with `scene=` gave the same picture at every frame (measured; ISSUES ME-39). Headless, this switch is safe.
    bpy.context.window.scene = scene
    print("BUILD", json.dumps(report))
    if args.mode == "still":
        _still(scene, args.out, args.frame)
    elif args.mode == "frames":
        Path(args.out).mkdir(parents=True, exist_ok=True)
        for frame in (int(f) for f in args.frames.split(",")):
            _still(scene, str(Path(args.out) / f"{args.mood}_{frame:04d}.png"), frame)
    elif args.mode == "sequence":
        _sequence(scene, args, report)
    elif args.mode == "views":
        _views(scene, args.out)
    else:
        bpy.ops.wm.save_as_mainfile(filepath=str(Path(args.out).resolve()), compress=True, relative_remap=True)
    print("DONE", args.mode, args.out)


main()

"""Quality checks for the eco-factory Blender render.

The render is a folder of RGBA PNG frames with straight alpha. The encoder checks its own
inputs; these checks answer what it cannot: is the sequence complete, does the loop close,
do the alpha edges carry a dark or bright fringe, and what does the animation look like.
Run from the repository root:

  python app/scripts/eco-factory/qa.py count  <frames_dir> --first 0 --last 719 [--validation 720]
  python app/scripts/eco-factory/qa.py seam   <frames_dir> --first 0 --validation 720
  python app/scripts/eco-factory/qa.py halo   <frame.png> [--out-dir <dir>]
  python app/scripts/eco-factory/qa.py sheet  <frames_dir> --frames 0,60,120 --out <sheet.png>

Exit codes: 0 PASS, 1 FAIL, 2 bad input (a missing folder or file, not a render problem).
"""

import argparse
import re
import sys
from pathlib import Path
from typing import NamedTuple, Sequence

import cv2
import numpy as np
from PIL import Image

EXIT_PASS, EXIT_FAIL, EXIT_BAD_INPUT = 0, 1, 2
FRAME_NAME = "frame_{:04d}.png"
FRAME_FILE = re.compile(r"frame_.*\.png")
HEX_COLOUR = re.compile(r"#([0-9A-Fa-f]{6})")
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
PNG_HEADER_LENGTH = 26
PNG_BIT_DEPTH_OFFSET = 24  # IHDR: after the signature, chunk length and type, width and height
REQUIRED_BIT_DEPTH = 8
NAMES_SHOWN = 5

SEAM_PERCENTILE = 99.9
SEAM_PIXEL_THRESHOLD = 2  # a pixel differs when some channel moves by more than this
SEAM_TOL_MEAN, SEAM_TOL_P999 = 0.5, 8.0

EDGE_ALPHA_MIN, EDGE_ALPHA_MAX = 8, 247  # anti-aliased: strictly between these alpha values
OPAQUE_MIN_ALPHA = 250
HALO_MAX_MEDIAN, HALO_MAX_P95 = 0.15, 0.35  # luminance on a 0..1 scale
LUMA_WEIGHTS = np.array([0.2126, 0.7152, 0.0722])  # Rec.709
HALO_BACKGROUNDS = {"on_white": (255, 255, 255), "on_dark": (0x11, 0x15, 0x1B)}

SHEET_COLS, SHEET_THUMB, SHEET_BG = 4, 360, "#EEF1F8"
SHEET_INK, SHEET_PAPER = (0x11, 0x15, 0x1B), (0xFF, 0xFF, 0xFF)
SHEET_LABEL_DIVISOR = 480  # label text scale = thumb / 480, so the label grows with the tile
SHEET_MIN_THUMB = 16


class BadInput(Exception):
    """The inputs are wrong, so the render cannot be judged (exit 2, not FAIL)."""


class SeamStats(NamedTuple):
    max_abs: int
    mean_abs: float
    p999_abs: float
    pct_over_threshold: float


class HaloStats(NamedTuple):
    edge_count: int
    median_signed: float
    p95_signed: float
    median_abs: float
    p95_abs: float


def verdict(passed: bool, label: str, detail: str) -> int:
    print(f"{'PASS' if passed else 'FAIL'}  {label}: {detail}")
    return EXIT_PASS if passed else EXIT_FAIL


def summarise(names: Sequence[str]) -> str:
    more = len(names) - NAMES_SHOWN
    return ", ".join(names[:NAMES_SHOWN]) + (f" and {more} more" if more > 0 else "")


def require_folder(folder: Path) -> Path:
    if not folder.is_dir():
        raise BadInput(f"not a folder: {folder}")
    return folder


def frame_path(folder: Path, index: int) -> Path:
    path = folder / FRAME_NAME.format(index)
    if not path.is_file():
        raise BadInput(f"{path.name} is missing from {folder}")
    return path


def png_bit_depth(path: Path) -> int | None:
    """Bit depth from the IHDR chunk, which Pillow's mode does not state. None if not a PNG."""
    with path.open("rb") as handle:
        header = handle.read(PNG_HEADER_LENGTH)
    if len(header) < PNG_HEADER_LENGTH or not header.startswith(PNG_SIGNATURE):
        return None
    return header[PNG_BIT_DEPTH_OFFSET]


def load_rgba(path: Path) -> np.ndarray:
    """An RGBA image as uint8 (H, W, 4). The stored RGB is straight (un-premultiplied)."""
    try:
        image = Image.open(path)
    except OSError as error:
        raise BadInput(f"cannot read {path}: {error}") from error
    with image:
        if image.mode != "RGBA":
            raise BadInput(f"{path.name} is {image.mode}, not RGBA (run `count` on the folder first)")
        return np.array(image, dtype=np.uint8)


def composite_over(rgba: np.ndarray, background: tuple[int, int, int]) -> np.ndarray:
    """Straight-alpha 'over' onto an opaque colour, as RGB uint8.

    Do this before any resize: resizing straight RGBA averages the colour of the transparent
    pixels into the edge, and that is the dark or bright fringe.
    """
    colour = rgba[..., :3].astype(np.float32)
    alpha = rgba[..., 3:4].astype(np.float32) / 255.0
    blended = colour * alpha + np.asarray(background, dtype=np.float32) * (1.0 - alpha)
    return np.clip(np.rint(blended), 0, 255).astype(np.uint8)


# --- count ---------------------------------------------------------------------


def check_frame_images(folder: Path, names: list[str]) -> tuple[tuple[int, int] | None, list[str]]:
    """Checks each named frame against the first one's size; returns that size and the problems."""
    problems: list[str] = []
    reference = None
    for name in names:
        path = folder / name
        try:
            with Image.open(path) as image:
                mode, size = image.mode, image.size
        except OSError as error:
            problems.append(f"{name} cannot be read ({error})")
            continue
        reference = reference or size
        if mode != "RGBA":
            problems.append(f"{name} is {mode}, not RGBA")
        elif size[0] != size[1]:
            problems.append(f"{name} is {size[0]}×{size[1]}, not square")
        elif size != reference:
            problems.append(f"{name} is {size[0]}×{size[1]}, expected {reference[0]}×{reference[1]}")
        elif png_bit_depth(path) != REQUIRED_BIT_DEPTH:
            problems.append(f"{name} is not an 8-bit PNG")
    return reference, problems


def cmd_count(args: argparse.Namespace) -> int:
    folder = require_folder(Path(args.frames_dir))
    if args.first < 0 or args.last < args.first:
        raise BadInput("need 0 <= --first <= --last")
    expected = [FRAME_NAME.format(index) for index in range(args.first, args.last + 1)]
    validation = FRAME_NAME.format(args.validation) if args.validation is not None else None
    present = {entry.name for entry in folder.iterdir() if entry.is_file() and FRAME_FILE.fullmatch(entry.name)}
    missing = [name for name in expected if name not in present]
    unexpected = sorted(present - set(expected) - {validation})
    problems = [f"missing {summarise(missing)}"] if missing else []
    problems += [f"unexpected {summarise(unexpected)}"] if unexpected else []
    size, image_problems = check_frame_images(folder, [name for name in expected + [validation] if name in present])
    problems += image_problems
    if problems:
        code = verdict(False, "count", f"{len(problems)} problem(s) in {folder}")
        for problem in problems:
            print(f"  - {problem}")
        return code
    detail = f"{len(expected)} frames {args.first:04d}–{args.last:04d}"
    if validation:
        detail += f", validation {args.validation:04d} {'present' if validation in present else 'absent'}"
    return verdict(True, "count", f"{detail}, {size[0]}×{size[1]} RGBA 8-bit")


# --- seam ----------------------------------------------------------------------


def seam_stats(diff: np.ndarray) -> SeamStats:
    return SeamStats(
        max_abs=int(diff.max()),
        mean_abs=float(diff.mean()),
        p999_abs=float(np.percentile(diff, SEAM_PERCENTILE)),
        pct_over_threshold=float(100.0 * np.mean(diff.max(axis=2) > SEAM_PIXEL_THRESHOLD)),
    )


def cmd_seam(args: argparse.Namespace) -> int:
    folder = require_folder(Path(args.frames_dir))
    first = load_rgba(frame_path(folder, args.first))
    validation = load_rgba(frame_path(folder, args.validation))
    if first.shape != validation.shape:
        return verdict(False, "seam", f"sizes differ: {first.shape[1]}×{first.shape[0]} vs {validation.shape[1]}×{validation.shape[0]}")
    stats = seam_stats(np.abs(first.astype(np.int16) - validation.astype(np.int16)))
    passed = stats.mean_abs <= args.tol_mean and stats.p999_abs <= args.tol_p999
    code = verdict(
        passed,
        "seam",
        f"frame {args.first:04d} vs validation {args.validation:04d}: "
        f"mean {stats.mean_abs:.3f} (limit {args.tol_mean}), p99.9 {stats.p999_abs:.2f} (limit {args.tol_p999})",
    )
    print(f"  max abs diff {stats.max_abs}, pixels differing by more than {SEAM_PIXEL_THRESHOLD}: "
          f"{stats.pct_over_threshold:.3f} %")
    return code


# --- halo ----------------------------------------------------------------------


def nearest_opaque(opaque: np.ndarray, ys: np.ndarray, xs: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Coordinates of the nearest opaque pixel to each pixel (ys, xs).

    cv2 measures from every non-zero pixel to the nearest zero pixel, so the zeros must be the
    opaque pixels. DIST_LABEL_PIXEL gives each of them its own label, which maps back to a
    coordinate. The labelled transform is approximate: in a sparse random test it named a
    neighbour up to 0.3 px farther than the true nearest, in about 0.2 % of the pixels.
    """
    not_opaque = np.where(opaque, 0, 255).astype(np.uint8)
    _, labels = cv2.distanceTransformWithLabels(
        not_opaque, cv2.DIST_L2, cv2.DIST_MASK_PRECISE, labelType=cv2.DIST_LABEL_PIXEL
    )
    opaque_ys, opaque_xs = np.nonzero(opaque)
    label_to_index = np.zeros(int(labels.max()) + 1, dtype=np.int64)
    label_to_index[labels[opaque_ys, opaque_xs]] = np.arange(opaque_ys.size)
    index = label_to_index[labels[ys, xs]]
    return opaque_ys[index], opaque_xs[index]


def halo_stats(rgba: np.ndarray) -> HaloStats | None:
    """Each anti-aliased edge pixel against its nearest fully opaque pixel; None if there are none.

    A dark or bright fringe shows as a luminance gap between an edge pixel and the solid colour
    beside it. PNG stores straight alpha, so the stored RGB is already un-premultiplied.
    """
    alpha = rgba[..., 3]
    opaque = alpha >= OPAQUE_MIN_ALPHA
    if not opaque.any():
        raise BadInput("no fully opaque pixels (alpha 250 or more), so edges have nothing to be compared with")
    edge_ys, edge_xs = np.nonzero((alpha >= EDGE_ALPHA_MIN) & (alpha <= EDGE_ALPHA_MAX))
    if edge_ys.size == 0:
        return None
    near_ys, near_xs = nearest_opaque(opaque, edge_ys, edge_xs)
    luma = (rgba[..., :3].astype(np.float64) @ LUMA_WEIGHTS) / 255.0
    signed = luma[edge_ys, edge_xs] - luma[near_ys, near_xs]
    absolute = np.abs(signed)
    return HaloStats(
        edge_count=int(edge_ys.size),
        median_signed=float(np.median(signed)),
        p95_signed=float(np.percentile(signed, 95)),
        median_abs=float(np.median(absolute)),
        p95_abs=float(np.percentile(absolute, 95)),
    )


def cmd_halo(args: argparse.Namespace) -> int:
    path = Path(args.image)
    rgba = load_rgba(path)
    stats = halo_stats(rgba)
    if args.out_dir:
        Path(args.out_dir).mkdir(parents=True, exist_ok=True)
        for suffix, background in HALO_BACKGROUNDS.items():
            target = Path(args.out_dir) / f"{path.stem}_{suffix}.png"
            Image.fromarray(composite_over(rgba, background)).save(target)
            print(f"  wrote {target}")
    if stats is None:
        return verdict(True, "halo", f"no anti-aliased edge pixels (alpha {EDGE_ALPHA_MIN}–{EDGE_ALPHA_MAX}); nothing to compare")
    passed = stats.median_abs <= HALO_MAX_MEDIAN and stats.p95_abs <= HALO_MAX_P95
    code = verdict(
        passed,
        "halo",
        f"{stats.edge_count} edge pixels: |Δ| median {stats.median_abs:.3f} (limit {HALO_MAX_MEDIAN}), "
        f"p95 {stats.p95_abs:.3f} (limit {HALO_MAX_P95})",
    )
    print(f"  signed Δ (edge − opaque neighbour): median {stats.median_signed:+.3f}, p95 {stats.p95_signed:+.3f}")
    return code


# --- sheet ---------------------------------------------------------------------


def parse_indices(text: str) -> list[int]:
    try:
        indices = [int(part) for part in text.split(",")]
    except ValueError as error:
        raise BadInput(f"--frames must be comma-separated frame numbers, got {text!r}") from error
    if min(indices) < 0:
        raise BadInput("frame numbers cannot be negative")
    return indices


def parse_colour(text: str) -> tuple[int, int, int]:
    match = HEX_COLOUR.fullmatch(text)
    if match is None:
        raise BadInput(f"--bg must look like #RRGGBB, got {text!r}")
    return tuple(int(match.group(1)[start:start + 2], 16) for start in (0, 2, 4))


def make_tile(rgba: np.ndarray, background: tuple[int, int, int], thumb: int, label: str) -> np.ndarray:
    """A thumbnail composited first, then scaled, with its label in a light box in the corner.

    The tile is RGB, so the colour constants are RGB too: cv2 writes the values as given.
    """
    tile = cv2.resize(composite_over(rgba, background), (thumb, thumb), interpolation=cv2.INTER_AREA)
    font, scale = cv2.FONT_HERSHEY_SIMPLEX, thumb / SHEET_LABEL_DIVISOR
    thickness = 2 if thumb >= 300 else 1
    (width, height), baseline = cv2.getTextSize(label, font, scale, thickness)
    pad = max(2, thumb // 60)
    cv2.rectangle(tile, (0, 0), (width + 2 * pad, height + baseline + 2 * pad), SHEET_PAPER, cv2.FILLED)
    cv2.putText(tile, label, (pad, pad + height), font, scale, SHEET_INK, thickness, cv2.LINE_AA)
    return tile


def cmd_sheet(args: argparse.Namespace) -> int:
    folder = require_folder(Path(args.frames_dir))
    if args.cols < 1 or args.thumb < SHEET_MIN_THUMB:
        raise BadInput(f"need --cols >= 1 and --thumb >= {SHEET_MIN_THUMB}")
    indices = parse_indices(args.frames)
    background = parse_colour(args.bg)
    tiles = [make_tile(load_rgba(frame_path(folder, index)), background, args.thumb, f"frame {index}") for index in indices]
    rows = -(-len(tiles) // args.cols)
    canvas = np.empty((rows * args.thumb, args.cols * args.thumb, 3), dtype=np.uint8)
    canvas[:] = background
    for slot, tile in enumerate(tiles):
        row, col = divmod(slot, args.cols)
        canvas[row * args.thumb:(row + 1) * args.thumb, col * args.thumb:(col + 1) * args.thumb] = tile
    target = Path(args.out)
    target.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(canvas).save(target)
    print(f"sheet: {len(indices)} frames, {rows} rows × {args.cols} cols, "
          f"{canvas.shape[1]}×{canvas.shape[0]} px -> {target}")
    return EXIT_PASS


# --- command line --------------------------------------------------------------


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Quality checks for the eco-factory frame sequence.")
    commands = parser.add_subparsers(dest="command", required=True)

    count = commands.add_parser("count", help="frames exist, share one size, are square 8-bit RGBA")
    count.add_argument("frames_dir")
    count.add_argument("--first", type=int, default=0)
    count.add_argument("--last", type=int, required=True)
    count.add_argument("--validation", type=int)
    count.set_defaults(run=cmd_count)

    seam = commands.add_parser("seam", help="the first frame matches the validation frame, so the loop closes")
    seam.add_argument("frames_dir")
    seam.add_argument("--first", type=int, default=0)
    seam.add_argument("--validation", type=int, required=True)
    seam.add_argument("--tol-mean", type=float, default=SEAM_TOL_MEAN)
    seam.add_argument("--tol-p999", type=float, default=SEAM_TOL_P999)
    seam.set_defaults(run=cmd_seam)

    halo = commands.add_parser("halo", help="anti-aliased edges carry no dark or bright fringe")
    halo.add_argument("image")
    halo.add_argument("--out-dir")
    halo.set_defaults(run=cmd_halo)

    sheet = commands.add_parser("sheet", help="contact sheet of chosen frames, composited before scaling")
    sheet.add_argument("frames_dir")
    sheet.add_argument("--frames", required=True)
    sheet.add_argument("--out", required=True)
    sheet.add_argument("--cols", type=int, default=SHEET_COLS)
    sheet.add_argument("--thumb", type=int, default=SHEET_THUMB)
    sheet.add_argument("--bg", default=SHEET_BG)
    sheet.set_defaults(run=cmd_sheet)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return args.run(args)
    except BadInput as error:
        print(f"BAD INPUT  {error}", file=sys.stderr)
        return EXIT_BAD_INPUT


if __name__ == "__main__":
    sys.exit(main())

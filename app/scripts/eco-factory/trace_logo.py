"""Trace the brand logo PNG into a closed 2D outline for the Blender factory.

The factory build extrudes the logo from logo_outline.json: outer rings counter-clockwise,
holes clockwise, logo 1 wide. The outline is derived from the PNG, so the JSON records the
PNG's sha256; rerun this tool whenever the logo changes.

    python app/scripts/eco-factory/trace_logo.py <input.png> <output.json> [--overlay <png>]
"""

import argparse
import hashlib
import io
import json
import math
import sys
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageDraw

DEFAULT_THRESHOLD = 128
DEFAULT_SIGMA_PX = 1.5
DEFAULT_SPACING_PX = 3.0
DEFAULT_MIN_COMPONENT_FRAC = 0.005
DEFAULT_MIN_HOLE_FRAC = 0.0005
MORPH_KERNEL_SIZE = (3, 3)
MIN_RING_POINTS = 8
GAUSS_RADIUS_SIGMAS = 3
COORD_DECIMALS = 5
AREA_DECIMALS = 6
UNITS = "bbox width = 1.0; origin at the bbox bottom-centre; +y up"
OVERLAY_LINE_PX = 2
OUTER_COLOUR = (255, 0, 0)
HOLE_COLOUR = (0, 0, 255)
WHITE_RGBA = (255, 255, 255, 255)
EXIT_OK = 0
EXIT_BAD_INPUT = 2
EXIT_NO_OUTER = 3

Contour = tuple[bool, np.ndarray]  # (is_hole, (N, 2) pixel points)
Oriented = tuple[bool, float, np.ndarray]  # (is_hole, area, points) in output units
Bbox = tuple[int, int, int, int]  # x0, y0, x1, y1 in pixels


class NoOuterContourError(ValueError):
    """Cleaning left no outer boundary, so there is nothing to extrude."""


def decode_rgba(data: bytes) -> np.ndarray:
    """Decode PNG bytes into an (H, W, 4) uint8 RGBA array."""
    with Image.open(io.BytesIO(data)) as image:
        return np.array(image.convert("RGBA"), dtype=np.uint8)


def clean_mask(mask: np.ndarray, min_component_area: float, min_hole_area: float) -> np.ndarray:
    """Open then close with a 3x3 ellipse, then drop small islands and fill pinholes."""
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, MORPH_KERNEL_SIZE)
    opened = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
    closed = cv2.morphologyEx(opened, cv2.MORPH_CLOSE, kernel)
    islands = keep_large_components(closed, min_component_area)
    return fill_small_holes(islands, min_hole_area)


def keep_large_components(mask: np.ndarray, min_area: float) -> np.ndarray:
    """Keep the 8-connected foreground islands that reach min_area pixels."""
    _, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    keep = np.zeros(len(stats), dtype=bool)
    keep[1:] = stats[1:, cv2.CC_STAT_AREA] >= min_area
    return np.where(keep[labels], 255, 0).astype(np.uint8)


def fill_small_holes(mask: np.ndarray, min_area: float) -> np.ndarray:
    """Fill background pockets under min_area that do not touch the border.

    Background is 4-connected, the rule findContours uses for holes, so both agree.
    """
    count, labels, stats, _ = cv2.connectedComponentsWithStats(cv2.bitwise_not(mask), connectivity=4)
    edge_labels = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    touches_edge = np.zeros(count, dtype=bool)
    touches_edge[edge_labels] = True
    pinhole = (stats[:, cv2.CC_STAT_AREA] < min_area) & ~touches_edge
    return np.where(pinhole[labels], 255, mask)


def find_contours(mask: np.ndarray) -> list[Contour]:
    """Return every boundary with enough points; RETR_CCOMP parent -1 marks an outer boundary."""
    contours, hierarchy = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    if not contours:
        return []
    parents = hierarchy[0][:, 3]
    return [
        (bool(parent != -1), contour.reshape(-1, 2).astype(np.float64))
        for contour, parent in zip(contours, parents)
        if len(contour) >= MIN_RING_POINTS
    ]


def smooth_closed(points: np.ndarray, sigma: float) -> np.ndarray:
    """Gaussian-smooth along the point index; the ring wraps so the seam has no kink."""
    if sigma <= 0:
        return points
    radius = math.ceil(GAUSS_RADIUS_SIGMAS * sigma)
    offsets = np.arange(-radius, radius + 1)
    kernel = np.exp(-0.5 * (offsets / sigma) ** 2)
    kernel /= kernel.sum()
    wrapped = points[np.arange(-radius, len(points) + radius) % len(points)]
    return np.column_stack([np.convolve(wrapped[:, axis], kernel, mode="valid") for axis in (0, 1)])


def resample_closed(points: np.ndarray, spacing: float) -> np.ndarray:
    """Resample at uniform arc length, closing segment included, first point not repeated."""
    ring = np.vstack([points, points[:1]])
    arc = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(ring, axis=0), axis=1))])
    count = max(MIN_RING_POINTS, round(float(arc[-1]) / spacing))
    targets = np.linspace(0.0, arc[-1], count, endpoint=False)
    return np.column_stack([np.interp(targets, arc, ring[:, axis]) for axis in (0, 1)])


def outer_bbox(contours: list[Contour]) -> Bbox:
    """Integer pixel bbox of the outer rings: the frame every output coordinate is measured in."""
    outers = [points for is_hole, points in contours if not is_hole]
    if not outers:
        raise NoOuterContourError("no outer contour survives cleaning; is the logo transparent or too small?")
    stacked = np.vstack(outers)
    low = stacked.min(axis=0).astype(int).tolist()
    high = stacked.max(axis=0).astype(int).tolist()
    return low[0], low[1], high[0], high[1]


def to_output_frame(points: np.ndarray, bbox: Bbox) -> np.ndarray:
    """Map pixels to units where the outer bbox is 1 wide, centred on x=0, bottom at y=0, y up."""
    x0, _, x1, y1 = bbox
    scale = x1 - x0
    return np.column_stack([(points[:, 0] - (x0 + x1) / 2) / scale, (y1 - points[:, 1]) / scale])


def signed_area(points: np.ndarray) -> float:
    """Shoelace area, positive for a counter-clockwise ring in a y-up frame."""
    x, y = points[:, 0], points[:, 1]
    return 0.5 * float(np.dot(x, np.roll(y, -1)) - np.dot(np.roll(x, -1), y))


def orient_ring(is_hole: bool, points: np.ndarray) -> Oriented:
    """Fixed winding (outers counter-clockwise, holes clockwise) so the consumer needs no orientation test."""
    area = signed_area(points)
    if (area > 0) != (not is_hole):
        points = points[::-1]
    return is_hole, abs(area), points


def extract_contours(
    rgba: np.ndarray,
    threshold: int = DEFAULT_THRESHOLD,
    sigma: float = DEFAULT_SIGMA_PX,
    spacing: float = DEFAULT_SPACING_PX,
    min_component_frac: float = DEFAULT_MIN_COMPONENT_FRAC,
    min_hole_frac: float = DEFAULT_MIN_HOLE_FRAC,
) -> dict[str, Any]:
    """Trace an RGBA array's alpha silhouette into the normalised outline document.

    Raises NoOuterContourError when cleaning leaves no outer boundary.
    """
    frame_area = rgba.shape[0] * rgba.shape[1]
    foreground = np.where(rgba[:, :, 3] >= threshold, 255, 0).astype(np.uint8)
    mask = clean_mask(foreground, min_component_frac * frame_area, min_hole_frac * frame_area)
    contours = find_contours(mask)
    bbox = outer_bbox(contours)
    rings = []
    for is_hole, points in contours:
        ring = to_output_frame(resample_closed(smooth_closed(points, sigma), spacing), bbox)
        rings.append(orient_ring(is_hole, ring))
    rings.sort(key=lambda item: (item[0], -item[1]))
    params = {
        "threshold": threshold,
        "sigma_px": float(sigma),
        "spacing_px": float(spacing),
        "min_component_frac": min_component_frac,
        "min_hole_frac": min_hole_frac,
    }
    return outline_document(bbox, rings, params)


def outline_document(bbox: Bbox, rings: list[Oriented], params: dict[str, Any]) -> dict[str, Any]:
    """Assemble the JSON body. Rounding happens here, once, after all the geometry."""
    x0, y0, x1, y1 = bbox
    return {
        "params": params,
        "units": UNITS,
        "bbox_px": {"x0": x0, "y0": y0, "x1": x1, "y1": y1},
        "aspect": round((y1 - y0) / (x1 - x0), COORD_DECIMALS),
        "contours": [
            {
                "kind": "hole" if is_hole else "outer",
                "area": round(area, AREA_DECIMALS),
                "points": np.round(points, COORD_DECIMALS).tolist(),
            }
            for is_hole, area, points in rings
        ],
    }


def source_block(path_arg: str, data: bytes, rgba: np.ndarray) -> dict[str, Any]:
    """Record which PNG the outline came from; the sha256 exposes a stale outline."""
    height, width = rgba.shape[:2]
    digest = hashlib.sha256(data).hexdigest()
    return {"file": path_arg.replace("\\", "/"), "sha256": digest, "width": width, "height": height}


def draw_overlay(rgba: np.ndarray, outline: dict[str, Any], output_path: Path) -> None:
    """Draw the JSON outline back in pixels over the source, so the overlay checks the file Blender reads."""
    height, width = rgba.shape[:2]
    backdrop = Image.new("RGBA", (width, height), WHITE_RGBA)
    image = Image.alpha_composite(backdrop, Image.fromarray(rgba)).convert("RGB")
    draw = ImageDraw.Draw(image)
    box = outline["bbox_px"]
    scale = box["x1"] - box["x0"]
    centre_x = (box["x0"] + box["x1"]) / 2
    for contour in outline["contours"]:
        colour = HOLE_COLOUR if contour["kind"] == "hole" else OUTER_COLOUR
        ring = [(x * scale + centre_x, box["y1"] - y * scale) for x, y in contour["points"]]
        draw.line(ring + ring[:1], fill=colour, width=OVERLAY_LINE_PX, joint="curve")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    image.save(output_path)


def build_parser() -> argparse.ArgumentParser:
    """Command-line interface; the defaults are the values the committed outline was made with."""
    parser = argparse.ArgumentParser(description="Trace the logo PNG into logo_outline.json.")
    parser.add_argument("input", help="RGBA PNG of the logo")
    parser.add_argument("output", help="JSON file to write")
    parser.add_argument("--overlay", help="PNG to write: the source with the outline drawn over it")
    parser.add_argument("--threshold", type=int, default=DEFAULT_THRESHOLD, help="alpha cut-off, 0-255")
    parser.add_argument("--sigma", type=float, default=DEFAULT_SIGMA_PX, help="smoothing in points; 0 disables")
    parser.add_argument("--spacing", type=float, default=DEFAULT_SPACING_PX, help="output point spacing in px")
    return parser


def main(argv: list[str] | None = None) -> int:
    """Run the CLI: 0 on success, 2 for unreadable input, 3 when no outer contour survives."""
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.sigma < 0 or args.spacing <= 0:
        parser.error("--sigma must be >= 0 and --spacing must be > 0")
    input_path = Path(args.input)
    if not input_path.is_file():
        print(f"error: input image not found: {args.input}", file=sys.stderr)
        return EXIT_BAD_INPUT
    data = input_path.read_bytes()
    try:
        rgba = decode_rgba(data)
    except OSError as error:
        print(f"error: {args.input} is not a readable image: {error}", file=sys.stderr)
        return EXIT_BAD_INPUT
    try:
        outline = extract_contours(rgba, args.threshold, args.sigma, args.spacing)
    except NoOuterContourError as error:
        print(f"error: {error}", file=sys.stderr)
        return EXIT_NO_OUTER
    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    document = {"source": source_block(args.input, data, rgba), **outline}
    output_path.write_text(json.dumps(document, indent=1) + "\n", encoding="utf-8", newline="\n")
    if args.overlay:
        draw_overlay(rgba, outline, Path(args.overlay))
    kinds = [contour["kind"] for contour in outline["contours"]]
    counts = [len(contour["points"]) for contour in outline["contours"]]
    print(
        f"{kinds.count('outer')} outer, {kinds.count('hole')} holes; points {counts}; "
        f"aspect {outline['aspect']}; wrote {args.output}"
    )
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())

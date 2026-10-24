"""The logo: the brand mark's outline, extruded into a standing ceramic slab.

The outline comes from `logo_outline.json`, traced from the original PNG by
`trace_logo.py` (smoothed, resampled, with the star as a hole), so the slab
keeps the mark's curls, notches and four-pointed star without the PNG's edge
noise (brief: never trace raw pixels). Kept as a curve so its depth and bevel
stay editable.
"""

import json
from pathlib import Path

from . import config as C
from .util import curve_shape

OUTLINE = Path(__file__).resolve().parent.parent / "logo_outline.json"


def load_outline() -> dict:
    """The traced outline: contours in units of the logo's width, origin at its bottom centre."""
    data = json.loads(OUTLINE.read_text(encoding="utf-8"))
    if not any(c["kind"] == "outer" for c in data["contours"]):
        raise ValueError(f"{OUTLINE} has no outer contour")
    return data


def build(coll, mats):
    """The logo slab standing on the ground behind the belt, facing the camera (-Y)."""
    data = load_outline()
    width = C.LOGO_WIDTH
    loops = [[(x * width, y * width) for x, y in contour["points"]] for contour in data["contours"]]
    logo = curve_shape("Factory_Logo", loops, extrude=C.LOGO_DEPTH / 2 - C.LOGO_BEVEL, bevel=C.LOGO_BEVEL, coll=coll, resolution=5)
    logo.data.materials.append(mats["logo"])
    logo.rotation_euler = (C.deg(90.0), 0.0, 0.0)
    logo.location = (C.LOGO_X, C.LOGO_Y + C.LOGO_DEPTH / 2, C.LOGO_Z)
    return {"logo": logo, "height": data["aspect"] * width}

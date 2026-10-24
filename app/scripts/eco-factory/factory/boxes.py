"""Task cubes: one Cube_Master mesh, one mesh per symbol, and the cubes that use them.

Every cube shares Cube_Master's geometry (brief: linked copies); its colour is
an object-level material, so the mint "done" cube is the same mesh as the
peach ones. A cube that changes state inside a gate carries both states'
children and swaps their visibility on the frame it is hidden (`motion.py`).
"""

from math import atan2, cos, pi, sin

import bmesh
import bpy
from mathutils import Matrix, Vector

from . import config as C
from .util import add_bevel, bake_to_mesh, bm_box, curve_shape, empty, join_meshes, mesh_from_bm, new_object, remove_object

SYMBOLS = ("blank", "gear", "branch", "stop", "check")
# curve space (x, y, extrude z) -> symbol space: drawn on the x-z plane, standing out along -y from y = 0
TO_FACE = Matrix(((1, 0, 0, 0), (0, 0, -1, -C.SYMBOL_DEPTH / 2), (0, 1, 0, 0), (0, 0, 0, 1)))


def _circle(cx: float, cy: float, r: float, n: int = 48):
    return [(cx + r * cos(2 * pi * i / n), cy + r * sin(2 * pi * i / n)) for i in range(n)]


def _gear(n_teeth: int = 8, root: float = 0.128, tip: float = 0.176):
    points = []
    per = 2 * pi / n_teeth
    for k in range(n_teeth):
        a = k * per
        for f, r in ((-0.5, root), (-0.27, root), (-0.2, tip), (0.2, tip), (0.27, root)):
            points.append((r * cos(a + f * per), r * sin(a + f * per)))
    return points


def _capsule(a, b, half: float, n: int = 12):
    """A rounded bar from a to b (2D) of half-width `half`."""
    ang = atan2(b[1] - a[1], b[0] - a[0])
    pts = [(b[0] + half * cos(ang - pi / 2 + pi * i / n), b[1] + half * sin(ang - pi / 2 + pi * i / n)) for i in range(n + 1)]
    pts += [(a[0] + half * cos(ang + pi / 2 + pi * i / n), a[1] + half * sin(ang + pi / 2 + pi * i / n)) for i in range(n + 1)]
    return pts


def _rounded_square(half: float, r: float, n: int = 8):
    pts = []
    for cx, cy, start in ((half - r, half - r, 0.0), (-half + r, half - r, pi / 2), (-half + r, -half + r, pi), (half - r, -half + r, 1.5 * pi)):
        pts += [(cx + r * cos(start + pi / 2 * i / n), cy + r * sin(start + pi / 2 * i / n)) for i in range(n + 1)]
    return pts


def _symbol_loops(kind: str) -> list[list]:
    """Each inner list is one curve (loops filled even-odd); separate curves may overlap."""
    if kind == "gear":
        return [[_gear(), _circle(0.0, 0.0, 0.058)]]
    if kind == "branch":
        centres = ((0.105, 0.11), (-0.11, 0.0), (0.105, -0.11))
        rings = [loop for c in centres for loop in (_circle(*c, 0.064), _circle(*c, 0.031))]
        left = centres[1]
        bars = []
        for c in (centres[0], centres[2]):
            d = Vector((c[0] - left[0], c[1] - left[1])).normalized()
            bars.append(_capsule((left[0] + d.x * 0.06, left[1] + d.y * 0.06), (c[0] - d.x * 0.06, c[1] - d.y * 0.06), 0.019))
        return [rings, [bars[0]], [bars[1]]]
    if kind == "stop":
        return [[_rounded_square(0.105, 0.035)]]
    if kind == "check":
        return [[_capsule((-0.125, 0.005), (-0.04, -0.085), 0.034)], [_capsule((-0.04, -0.085), (0.135, 0.1), 0.034)]]
    raise ValueError(kind)


def _symbol_mesh(kind: str, coll, material):
    meshes, temps = [], []
    for i, loops in enumerate(_symbol_loops(kind)):
        temp = curve_shape(f"tmp_{kind}_{i}", loops, C.SYMBOL_DEPTH / 2, 0.011, coll, resolution=3)
        temps.append(temp)
        meshes.append(bake_to_mesh(temp, f"tmp_{kind}_{i}"))
    mesh = join_meshes(f"Symbol_{kind}", meshes)
    mesh.transform(TO_FACE)
    mesh.materials.append(material)
    for temp in temps:
        remove_object(temp)
    for part in meshes:
        bpy.data.meshes.remove(part)
    return mesh


def _cube_mesh(coll, material):
    bm = bmesh.new()
    bm_box(bm, (C.CUBE, C.CUBE, C.CUBE))
    temp = new_object("tmp_cube", mesh_from_bm("tmp_cube", bm), coll)
    add_bevel(temp, C.CUBE_BEVEL, segments=6, angle=0.5)
    mesh = bake_to_mesh(temp, "Cube_Master")
    remove_object(temp)
    mesh.materials.clear()
    mesh.materials.append(material)
    return mesh


def build_masters(masters, mats) -> dict:
    """Cube_Master and the four symbol meshes, each shown once on a hidden master object."""
    meshes = {"cube": _cube_mesh(masters, mats["box"])}
    for kind in ("gear", "branch", "stop"):
        meshes[kind] = _symbol_mesh(kind, masters, mats["symbol"])
    meshes["check"] = _symbol_mesh("check", masters, mats["success_mark"])
    for i, (key, mesh) in enumerate(meshes.items()):
        name = "Cube_Master" if key == "cube" else f"Symbol_Master_{key}"
        obj = new_object(name, mesh, masters, location=(-6.0 + 0.8 * i, 4.0, 0.3))
        obj.hide_render = True
    return meshes


def _body(name, coll, parent, meshes, material):
    obj = new_object(name, meshes["cube"], coll, parent=parent)
    obj.material_slots[0].link = "OBJECT"
    obj.material_slots[0].material = material
    return obj


def _symbol(name, kind, coll, parent, meshes):
    """The symbol on the cube's -y face, standing just proud of it."""
    if kind == "blank":
        return []
    return [new_object(f"{name}_Symbol_{kind}", meshes[kind], coll, parent=parent, location=(0.0, -C.CUBE / 2 + 0.004, 0.0))]


def make_cube(name: str, states: list[str], coll, meshes, mats) -> dict:
    """A cube showing `states` in turn (one or two of SYMBOLS).

    Returns its carrier and three lists: parts shown throughout, parts shown
    before the swap, parts shown after it. A body is shared across the swap
    when its colour does not change, so the cube itself never flickers.
    """
    if not 1 <= len(states) <= 2 or any(kind not in SYMBOLS for kind in states):
        raise ValueError(f"{name}: states must be one or two of {SYMBOLS}, got {states}")
    carrier = empty(name, coll, size=0.35, kind="CUBE")
    colour = lambda kind: mats["success" if kind == "check" else "box"]
    first, last = states[0], states[-1]
    always, before, after = [], _symbol(name, first, coll, carrier, meshes), []
    if len(states) == 2:
        after = _symbol(name, last, coll, carrier, meshes)
    if colour(first) is colour(last):
        always.append(_body(f"{name}_Body", coll, carrier, meshes, colour(first)))
    else:
        before.append(_body(f"{name}_Body_{first}", coll, carrier, meshes, colour(first)))
        after.append(_body(f"{name}_Body_{last}", coll, carrier, meshes, colour(last)))
    if len(states) == 1:
        always, before = always + before, []
    return {"carrier": carrier, "always": always, "before": before, "after": after, "states": states}

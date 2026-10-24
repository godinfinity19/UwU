"""The conveyor: one circular arc in front of the logo, its housing, slats and gates.

The belt is an indexing conveyor (brief): it stands still while the arms work
and moves one pitch at a time. On a circular arc, moving every slat by a
distance d along the belt is a rotation about the arc's centre by d / R, so all
slats hang from one carrier and the whole belt is one animated angle.

Between the five stops sit four processing gates. A cube changes its symbol
only while it is fully inside a gate, which is what lets a 12 s loop end
exactly where it began without a symbol ever changing in sight (brief, loop).
"""

from math import cos, sin

import bmesh
from mathutils import Matrix, Vector

from . import config as C
from .util import add_bevel, bm_arc_block, bm_box, bm_cylinder, bm_prism, empty, mesh_from_bm, new_object, set_material

MARGIN = C.BELT_MARGIN
LENGTH = (C.STATIONS_ON_BELT - 1) * C.PITCH + 2 * MARGIN
R = LENGTH / C.deg(C.BELT_ARC)  # the arc holds exactly the stops and the margins
T0 = C.deg(270.0 - C.BELT_ARC / 2)  # left end, counter-clockwise from +X; the front of the arc is at 270
T1 = C.deg(270.0 + C.BELT_ARC / 2)
HALF = C.BELT_WIDTH / 2
OUTER_FACE = HALF + C.RAIL_OUTER[0]
INNER_FACE = HALF + C.CURB_INNER[0]


# --- the path ----------------------------------------------------------------

def theta(s: float) -> float:
    """Angle on the arc at belt distance `s` (radians)."""
    return T0 + s / R


def tangent(s: float) -> Vector:
    """Direction of travel; past either end the belt's line runs straight on."""
    t = theta(min(max(s, 0.0), LENGTH))
    return Vector((-sin(t), cos(t), 0.0))


def outward(s: float) -> Vector:
    """Unit vector from the arc's centre through the belt at `s` (towards the camera side)."""
    t = theta(min(max(s, 0.0), LENGTH))
    return Vector((cos(t), sin(t), 0.0))


def point(s: float, z: float = 0.0) -> Vector:
    """The belt's centre line at distance `s`, at height `z`; straight beyond the ends."""
    if s < 0.0:
        return point(0.0, z) + tangent(0.0) * s
    if s > LENGTH:
        return point(LENGTH, z) + tangent(LENGTH) * (s - LENGTH)
    t = theta(s)
    return Vector((R * cos(t), R * sin(t), z))


def stop(k: int) -> float:
    """Belt distance of stop k (0 = the first, by the feed arm)."""
    return MARGIN + k * C.PITCH


def gate(k: int) -> float:
    """Belt distance of the gate between stop k and stop k + 1."""
    return stop(k) + C.PITCH / 2


def frame_at(s: float, z: float = 0.0) -> Matrix:
    """A world matrix on the path: x along the travel, z up, y towards the arc's centre."""
    x, z_axis = tangent(s), Vector((0.0, 0.0, 1.0))
    y = z_axis.cross(x)
    m = Matrix((x, y, z_axis)).transposed().to_4x4()
    m.translation = point(s, z)
    return m


def section_frame(s: float) -> Matrix:
    """Local axes for cross-sections: x towards the centre, y up, z along the travel."""
    t, n = tangent(s), outward(s)
    m = Matrix((-n, Vector((0.0, 0.0, 1.0)), t)).transposed().to_4x4()
    m.translation = point(s)
    return m


# --- the housing ---------------------------------------------------------------

def _arc_object(name, r_in, r_out, s0, s1, z0, z1, coll, material, bevel):
    bm = bmesh.new()
    steps = max(4, int(abs(s1 - s0) / 0.05))
    bm_arc_block(bm, r_in, r_out, theta(s0), theta(s1), z0, z1, steps)
    obj = new_object(name, mesh_from_bm(name, bm), coll)
    set_material(obj, material)
    if bevel:
        add_bevel(obj, bevel, segments=3)
    return obj


def _housing(coll, mats) -> None:
    cap = C.END_CAP_LENGTH / 2
    _arc_object("Belt_Bed", R - HALF, R + HALF, -cap, LENGTH + cap, 0.3, 0.41, coll, mats["bed"], 0.01)
    _arc_object("Belt_InnerCurb", R - INNER_FACE, R - HALF, -cap, LENGTH + cap, C.HOUSING_BOTTOM, C.CURB_INNER[1], coll, mats["body"], 0.045)
    _arc_object("Belt_InnerTrim", R - HALF - 0.05, R - HALF + 0.004, -cap, LENGTH + cap, C.CURB_INNER[1] - 0.004, C.CURB_INNER[1] + 0.022, coll, mats["metal"], 0.008)
    joints = [-cap] + [gate(k) for k in range(C.STATIONS_ON_BELT - 1)] + [LENGTH + cap]
    last = len(joints) - 2
    leg = C.BRIDGE_LENGTH / 2 + 0.07  # a gate's leg covers the rail this far either side of its joint
    for i, (a, b) in enumerate(zip(joints, joints[1:])):
        lo, hi = a + (0.01 if i else 0.0), b - (0.01 if i < last else 0.0)
        _arc_object(f"Belt_Rail_{i}", R + HALF, R + OUTER_FACE, lo, hi, C.HOUSING_BOTTOM, C.RAIL_OUTER[1], coll, mats["body"], 0.05)
        p0, p1 = lo + (0.1 if i == 0 else leg), hi - (0.1 if i == last else leg)
        _arc_object(f"Belt_Panel_{i}", R + OUTER_FACE - 0.01, R + OUTER_FACE + 0.026, p0, p1, 0.22, 0.5, coll, mats["accent"], 0.035)
        _arc_object(f"Belt_Strip_{i}", R + OUTER_FACE + 0.02, R + OUTER_FACE + 0.04, p0 + 0.12, p1 - 0.12, 0.345, 0.378, coll, mats["glow"], 0.012)
        mid = (p0 + p1) / 2
        _foot(f"Belt_FootOuter_{i}", point(mid) + outward(mid) * (HALF + 0.04), coll, mats["accent"])
        if i % 2 == 0:
            _foot(f"Belt_FootInner_{i}", point(mid) - outward(mid) * (HALF + 0.06), coll, mats["accent"])
    for k in range(C.STATIONS_ON_BELT - 1):
        _button(f"Belt_Joint_{k}", gate(k), coll, mats)


def _foot(name, where, coll, material):
    bm = bmesh.new()
    radius, height = C.FOOT
    bm_cylinder(bm, radius, height, Matrix.Translation((0, 0, height / 2)), segments=32)
    obj = new_object(name, mesh_from_bm(name, bm), coll, location=(where.x, where.y, 0.0))
    set_material(obj, material)
    add_bevel(obj, 0.025, segments=3)
    return obj


def _button(name, s, coll, mats):
    """The round coral cap with a champagne ring at each rail joint."""
    n = outward(s)
    rotation = Vector((0.0, 0.0, 1.0)).rotation_difference(n).to_euler()
    where = point(s, 0.36) + n * (OUTER_FACE + 0.01)
    for suffix, radius, depth, material, push in (("Ring", 0.13, 0.04, mats["metal"], 0.0), ("Cap", 0.1, 0.07, mats["accent"], 0.02)):
        bm = bmesh.new()
        bm_cylinder(bm, radius, depth, Matrix.Translation((0, 0, depth / 2 + push)), segments=40)
        obj = new_object(f"{name}_{suffix}", mesh_from_bm(name, bm), coll, location=where, rotation=rotation)
        set_material(obj, material)
        add_bevel(obj, 0.018, segments=3)


# --- gates and end caps ----------------------------------------------------------

def _gate(k: int, coll, mats):
    s = gate(k)
    name = f"Gate_{k}"
    ceiling, roof = C.BELT_TOP + C.BRIDGE_CLEAR, C.BELT_TOP + C.BRIDGE_CLEAR + C.BRIDGE_ROOF
    outer, inner, wall, low = -(OUTER_FACE + 0.01), INNER_FACE - 0.01, C.BRIDGE_WALL, 0.5
    profile = [(outer, low), (outer + wall, low), (outer + wall, ceiling), (inner - wall, ceiling),
               (inner - wall, low), (inner, low), (inner, roof), (outer, roof)]
    shift = Matrix.Translation((0.0, 0.0, -C.BRIDGE_LENGTH / 2))
    bm = bmesh.new()
    bm_prism(bm, profile, C.BRIDGE_LENGTH, shift)
    body = new_object(name, mesh_from_bm(name, bm, smooth=True), coll)
    body.matrix_world = section_frame(s)
    set_material(body, mats["gate"])  # the belt's own charcoal: machinery the cubes pass through, not more cubes
    add_bevel(body, C.BRIDGE_ROUND, segments=6)
    # a dark lining, so a glance into the tunnel's mouth finds shadow, not a cube
    bm = bmesh.new()
    left, right = outer + wall, inner - wall
    bm_box(bm, (right - left - 0.02, 0.01, C.BRIDGE_LENGTH - 0.02), ((left + right) / 2, ceiling - 0.006, 0.0))
    lining = new_object(f"{name}_Lining", mesh_from_bm(name, bm), coll, parent=body)
    set_material(lining, mats["interior"])
    # a warm strip under the roof at each mouth: the gate reads as a lit processing chamber, like the stations' doorways
    for end in (-1.0, 1.0):
        bm = bmesh.new()
        bm_box(bm, (right - left - 0.12, 0.025, 0.05), ((left + right) / 2, ceiling - 0.03, end * (C.BRIDGE_LENGTH / 2 - 0.07)))
        strip = new_object(f"{name}_MouthGlow_{'in' if end < 0 else 'out'}", mesh_from_bm(name, bm), coll, parent=body)
        set_material(strip, mats["glow"])
    bm = bmesh.new()
    bm_box(bm, (right - left - 0.1, 0.025, 0.2), ((left + right) / 2, roof + 0.004, 0.0))  # stays on the roof's flat, inside the bevel
    band = new_object(f"{name}_RoofBand", mesh_from_bm(name, bm), coll, parent=body)
    set_material(band, mats["accent"])
    add_bevel(band, 0.01, segments=2)
    doors = [_door(f"{name}_Door_{side}", body, (left, right, ceiling), end, coll, mats) for side, end in (("in", -1.0), ("out", 1.0))]
    # the coral face towards the camera, and the arrow that glows while a cube is inside
    bm = bmesh.new()
    bm_box(bm, (0.03, ceiling - 0.62, C.BRIDGE_LENGTH - 0.16), (outer - 0.012, (ceiling + 0.62) / 2 + 0.02, 0.0))
    panel = new_object(f"{name}_Panel", mesh_from_bm(name, bm), coll, parent=body)
    set_material(panel, mats["accent"])
    add_bevel(panel, 0.04, segments=3)
    arrow = [(-0.17, -0.032), (0.03, -0.032), (0.03, -0.095), (0.17, 0.0), (0.03, 0.095), (0.03, 0.032), (-0.17, 0.032)]
    face = Matrix(((0, 0, -1, outer - 0.026), (0, 1, 0, (ceiling + 0.62) / 2 + 0.02), (1, 0, 0, 0.0), (0, 0, 0, 1)))
    bm = bmesh.new()
    bm_prism(bm, arrow, 0.02, face)
    glyph = new_object(f"{name}_Arrow", mesh_from_bm(name, bm), coll, parent=body)
    set_material(glyph, mats["gate_glow"])
    add_bevel(glyph, 0.01, segments=2)
    return body, doors


def _door(name, gate_body, opening, end: float, coll, mats):
    """A door across one mouth, hinged at the ceiling: keyed scale y = 1 is shut, ~0 is rolled up into the roof."""
    left, right, ceiling = opening
    height = ceiling - C.BELT_TOP - 0.006
    bm = bmesh.new()
    bm_box(bm, (right - left - 0.012, height, 0.03), ((left + right) / 2, -height / 2, 0.0))
    door = new_object(name, mesh_from_bm(name, bm), coll, parent=gate_body, location=(0.0, ceiling, end * (C.BRIDGE_LENGTH / 2 - 0.035)))
    set_material(door, mats["accent"])
    add_bevel(door, 0.01, segments=2)
    return door


def _end_cap(name, s, coll, mats):
    bm = bmesh.new()
    bm_box(bm, (2 * OUTER_FACE + 0.04, 0.17, C.END_CAP_LENGTH), (0.0, 0.555, 0.0))
    cap = new_object(name, mesh_from_bm(name, bm), coll)
    cap.matrix_world = section_frame(s)
    set_material(cap, mats["body"])
    add_bevel(cap, 0.05, segments=3)
    bm = bmesh.new()
    bm_box(bm, (2 * OUTER_FACE - 0.2, 0.02, C.END_CAP_LENGTH * 0.5), (0.0, 0.645, 0.0))
    stripe = new_object(f"{name}_Stripe", mesh_from_bm(name, bm), coll, parent=cap)
    set_material(stripe, mats["accent"])
    add_bevel(stripe, 0.008, segments=2)


# --- slats -----------------------------------------------------------------------

def slat_positions() -> list[float]:
    """Belt distance of every slat at frame 0: the visible run plus one pitch waiting before the start."""
    first = -C.PITCH + C.SLAT_SPACING / 2
    count = int((LENGTH - first) / C.SLAT_SPACING) + 1
    return [first + i * C.SLAT_SPACING for i in range(count)]


def _slats(coll, rig, mats):
    carrier = empty("Belt_Carrier", rig, size=0.6, kind="CIRCLE")
    bm = bmesh.new()
    bm_box(bm, (C.SLAT_WIDTH, C.BELT_WIDTH - 0.04, C.SLAT_THICKNESS))
    slat_mesh = mesh_from_bm("Belt_Slat", bm)
    slats = []
    for i, s in enumerate(slat_positions()):
        t = theta(s)
        where = (R * cos(t), R * sin(t), C.BELT_TOP - C.SLAT_THICKNESS / 2)
        obj = new_object(f"Belt_Slat_{i:02d}", slat_mesh, coll, parent=carrier, location=where, rotation=(0.0, 0.0, t + C.deg(90.0)))
        if i == 0:
            set_material(obj, mats["belt"])
        add_bevel(obj, 0.018, segments=2)
        slats.append((obj, s))
    return carrier, slats


def build(coll, rig, mats) -> dict:
    """Housing, gates, end caps and slats; returns what the animation needs."""
    _housing(coll, mats)
    built = [_gate(k, coll, mats) for k in range(C.STATIONS_ON_BELT - 1)]
    gates, doors = [body for body, _ in built], [door for _, pair in built for door in pair]
    _end_cap("Belt_EndCap_Start", 0.0, coll, mats)
    _end_cap("Belt_EndCap_End", LENGTH, coll, mats)
    carrier, slats = _slats(coll, rig, mats)
    return {"carrier": carrier, "slats": slats, "gates": gates, "doors": doors}

"""The two stations at the sides: feed (left) and receiving (right).

Each is a ceramic housing whose doorway faces its belt stop, a lip deck in
front of the doorway where the arm picks or places a cube, a glowing doorway,
and a roll-up shutter. The shutter is what hides the loop's recycling: cubes
appear and disappear only behind it (brief: no visible teleport). The arm
stands on the roof and reaches along the station's axis, so the camera sees it
from the side.
"""

from math import cos, sin

import bmesh
import bpy
from mathutils import Matrix, Vector

from . import belt
from . import config as C
from .util import add_bevel, bm_box, bm_cylinder, frame_matrix, mesh_from_bm, new_object, set_material

UP = Vector((0.0, 0.0, 1.0))
REST_Z = C.BELT_TOP + C.CUBE / 2


class Station:
    """Where a station is, in its own frame: u into the station, w across, z up; origin on the doorway plane."""

    def __init__(self, side: str):
        self.side = side
        self.stop_s = belt.stop(0 if side == "left" else C.STATIONS_ON_BELT - 1)
        bearing = C.deg(C.STATION_BEARING if side == "left" else 180.0 - C.STATION_BEARING)
        self.towards = Vector((cos(bearing), sin(bearing), 0.0))  # from the station to its stop
        self.u = -self.towards
        self.w = UP.cross(self.u)
        self.outward_sign = 1.0 if self.w.y < 0.0 else -1.0  # the side face the camera sees
        self.origin = belt.point(self.stop_s) - self.towards * C.DOOR_TO_STOP

    def matrix(self) -> Matrix:
        m = Matrix((self.u, self.w, UP)).transposed().to_4x4()
        m.translation = self.origin
        return m

    def at(self, u: float, w: float = 0.0, z: float = 0.0) -> Vector:
        """A world point from station coordinates."""
        return self.origin + self.u * u + self.w * w + UP * z

    def _cube(self, u: float) -> Matrix:
        """A resting cube on the station's axis, its symbol face (-y) turned towards the camera."""
        heading = self.towards if UP.cross(self.towards).y > 0.0 else -self.towards
        return frame_matrix(self.at(u, 0.0, REST_Z), heading)

    def lip_matrix(self) -> Matrix:
        return self._cube(-C.LIP_LENGTH / 2)

    def chamber_matrix(self) -> Matrix:
        """Where a cube waits inside, behind the shutter's line."""
        return self._cube(C.CHAMBER_DEPTH / 2 + 0.02)

    def arm_base(self) -> Vector:
        return self.at(C.ARM_AXIS_INSET, 0.0, C.STATION_TOP)


def _part(name, bm, coll, parent, material, bevel, segments=3):
    obj = new_object(name, mesh_from_bm(name, bm), coll, parent=parent)
    set_material(obj, material)
    if bevel:
        add_bevel(obj, bevel, segments=segments)
    return obj


def _body(st: Station, prefix: str, coll, helpers, mats):
    bm = bmesh.new()
    height = C.STATION_TOP - C.HOUSING_BOTTOM
    bm_box(bm, (C.STATION_DEPTH, C.STATION_WIDTH, height), (C.STATION_DEPTH / 2, 0.0, C.HOUSING_BOTTOM + height / 2))
    body = new_object(f"{prefix}_Body", mesh_from_bm(prefix, bm), coll)
    body.matrix_world = st.matrix()
    set_material(body, mats["body"])
    # the doorway and its chamber: a cutter whose material becomes the chamber's walls
    bm = bmesh.new()
    door_h = C.DOOR_TOP - C.BELT_TOP
    bm_box(bm, (C.CHAMBER_DEPTH + 0.2, C.DOOR_WIDTH, door_h), ((C.CHAMBER_DEPTH - 0.2) / 2, 0.0, C.BELT_TOP + door_h / 2))
    cutter = new_object(f"{prefix}_DoorCutter", mesh_from_bm(prefix, bm), helpers, parent=body)
    set_material(cutter, mats["interior"])
    cutter.display_type = "WIRE"
    cutter.hide_render = True
    boolean = body.modifiers.new("Doorway", "BOOLEAN")
    boolean.operation = "DIFFERENCE"
    boolean.solver = "EXACT"
    boolean.object = cutter
    if hasattr(boolean, "material_mode"):
        boolean.material_mode = "TRANSFER"
    add_bevel(body, 0.07, segments=4)
    return body


def _details(st: Station, prefix: str, body, coll, mats) -> dict:
    door_h = C.DOOR_TOP - C.BELT_TOP
    side = st.outward_sign
    # champagne frame round the doorway
    bm = bmesh.new()
    t, half_w = 0.05, C.DOOR_WIDTH / 2
    for size, centre in (((0.04, C.DOOR_WIDTH + 2 * t, t), (-0.012, 0.0, C.DOOR_TOP + t / 2)),
                         ((0.04, t, door_h + t), (-0.012, -half_w - t / 2, C.BELT_TOP + door_h / 2 + t / 2)),
                         ((0.04, t, door_h + t), (-0.012, half_w + t / 2, C.BELT_TOP + door_h / 2 + t / 2))):
        bm_box(bm, size, centre)
    _part(f"{prefix}_DoorFrame", bm, coll, body, mats["metal"], 0.018)
    bm = bmesh.new()
    bm_box(bm, (0.08, C.DOOR_WIDTH - 0.12, 0.03), (0.12, 0.0, C.DOOR_TOP - 0.02))
    _part(f"{prefix}_DoorGlow", bm, coll, body, mats["glow"], 0.01)
    # side panel with a light strip and a round button, on the face the camera sees
    w_face = side * (C.STATION_WIDTH / 2 + 0.012)
    bm = bmesh.new()
    bm_box(bm, (C.STATION_DEPTH - 0.36, 0.03, 0.42), (C.STATION_DEPTH / 2 + 0.05, w_face, 0.62))
    _part(f"{prefix}_SidePanel", bm, coll, body, mats["accent"], 0.05)
    bm = bmesh.new()
    bm_box(bm, (C.STATION_DEPTH - 0.6, 0.02, 0.05), (C.STATION_DEPTH / 2 + 0.05, w_face + side * 0.02, 0.62))
    _part(f"{prefix}_SideStrip", bm, coll, body, mats["glow"], 0.015)
    roll = Matrix.Rotation(C.deg(90.0), 4, "X")
    for suffix, radius, depth, material in (("ButtonRing", 0.12, 0.03, mats["metal"]), ("Button", 0.09, 0.06, mats["accent"])):
        bm = bmesh.new()
        bm_cylinder(bm, radius, depth, Matrix.Translation((0.17, w_face + side * depth / 2, 0.95)) @ roll, segments=36)
        _part(f"{prefix}_{suffix}", bm, coll, body, material, 0.012)
    # feet
    for i, (u, w) in enumerate(((0.16, -0.46), (0.16, 0.46), (C.STATION_DEPTH - 0.16, -0.46), (C.STATION_DEPTH - 0.16, 0.46))):
        bm = bmesh.new()
        bm_cylinder(bm, 0.12, C.HOUSING_BOTTOM, Matrix.Translation((u, w, C.HOUSING_BOTTOM / 2)), segments=32)
        _part(f"{prefix}_Foot_{i}", bm, coll, body, mats["accent"], 0.025)
    # the turntable the arm stands on
    base = Vector((C.ARM_AXIS_INSET, 0.0, C.STATION_TOP))
    bm = bmesh.new()
    bm_cylinder(bm, C.TURNTABLE[0] + 0.03, 0.03, Matrix.Translation(base + Vector((0, 0, 0.015))), segments=48)
    _part(f"{prefix}_TurntableRing", bm, coll, body, mats["metal"], 0.01)
    bm = bmesh.new()
    bm_cylinder(bm, C.TURNTABLE[0], C.TURNTABLE[1], Matrix.Translation(base + Vector((0, 0, 0.03 + C.TURNTABLE[1] / 2))), segments=48)
    _part(f"{prefix}_Turntable", bm, coll, body, mats["accent"], 0.03)
    return {"body": body}


def _lip(st: Station, prefix: str, body, coll, mats):
    deck_top = C.BELT_TOP - 0.035
    bm = bmesh.new()
    bm_box(bm, (C.LIP_LENGTH, C.LIP_WIDTH, deck_top - C.HOUSING_BOTTOM), (-C.LIP_LENGTH / 2, 0.0, (deck_top + C.HOUSING_BOTTOM) / 2))
    _part(f"{prefix}_Lip", bm, coll, body, mats["body"], 0.05)
    bm = bmesh.new()
    bm_box(bm, (C.LIP_LENGTH - 0.16, 0.025, 0.12), (-C.LIP_LENGTH / 2, st.outward_sign * (C.LIP_WIDTH / 2 + 0.008), 0.28))
    _part(f"{prefix}_LipBand", bm, coll, body, mats["accent"], 0.01)
    roll = Matrix.Rotation(C.deg(90.0), 4, "X")
    for i in range(4):
        u = -C.LIP_LENGTH + 0.13 + i * (C.LIP_LENGTH - 0.26) / 3
        bm = bmesh.new()
        bm_cylinder(bm, 0.035, C.LIP_WIDTH - 0.14, Matrix.Translation((u, 0.0, C.BELT_TOP - 0.035)) @ roll, segments=20)
        _part(f"{prefix}_Roller_{i}", bm, coll, body, mats["metal"], 0.008, segments=2)


def _shutter(st: Station, prefix: str, body, coll, mats):
    """Pivots at the doorway's top edge; keyed scale z = 1 is closed, ~0 is rolled up."""
    door_h = C.DOOR_TOP - C.BELT_TOP
    bm = bmesh.new()
    bm_box(bm, (0.03, C.DOOR_WIDTH - 0.01, door_h - 0.004), (0.0, 0.0, -(door_h - 0.004) / 2))
    shutter = new_object(f"{prefix}_Shutter", mesh_from_bm(prefix, bm), coll, parent=body, location=(0.07, 0.0, C.DOOR_TOP))
    set_material(shutter, mats["accent"])
    add_bevel(shutter, 0.012, segments=2)
    return shutter


def _chamber_light(st: Station, prefix: str, body, coll):
    light = bpy.data.lights.new(f"{prefix}_ChamberLight", "POINT")
    light.energy = 18.0
    light.color = (1.0, 0.72, 0.38)
    light.shadow_soft_size = 0.15
    obj = new_object(f"{prefix}_ChamberLight", light, coll, parent=body, location=(0.32, 0.0, C.DOOR_TOP - 0.12))
    return obj


def build(side: str, coll, helpers, mats) -> dict:
    """A station on `side` ("left" feeds the belt, "right" receives from it)."""
    st = Station(side)
    prefix = "FeedStation" if side == "left" else "ReceiveStation"
    body = _body(st, prefix, coll, helpers, mats)
    _details(st, prefix, body, coll, mats)
    _lip(st, prefix, body, coll, mats)
    shutter = _shutter(st, prefix, body, coll, mats)
    _chamber_light(st, prefix, body, coll)
    return {"station": st, "body": body, "shutter": shutter}

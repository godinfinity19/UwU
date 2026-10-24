"""The two arms: a chain of separate objects, each pivoting at its joint (brief).

Base -> Shoulder (yaw) -> UpperArm (pitch) -> Elbow (pitch) -> Forearm ->
Wrist (pitch, keeps the gripper vertical) -> GripperRoot (roll) -> Jaw_L / Jaw_R
(slide). The arm is posed by an analytic two-link solve, elbow up, so there is
no IK solver that could flip between frames: every frame's angles are computed
and keyed (`motion.py`).
"""

from dataclasses import dataclass
from math import acos, atan2, cos, pi, sin, sqrt

import bmesh
import bpy
from mathutils import Matrix, Vector

from . import config as C
from .util import add_bevel, bm_box, bm_cylinder, empty, mesh_from_bm, new_object, set_material

ALONG_X = Matrix.Rotation(pi / 2, 4, "Y")  # a cylinder's axis (local Z) turned onto local X, the pitch axis
REACH = C.UPPER_ARM + C.FOREARM


@dataclass
class Pose:
    yaw: float
    shoulder: float  # from vertical, towards the reach
    elbow: float  # relative to the upper arm
    wrist: float  # relative to the forearm; the three sum to pi, so the gripper hangs straight down


def solve(base: Vector, grip: Vector) -> Pose:
    """Joint angles that put the grip centre on `grip` for an arm whose turntable is at `base`."""
    wrist = grip + Vector((0.0, 0.0, C.GRIP_DROP))
    flat = Vector((wrist.x - base.x, wrist.y - base.y))
    yaw = atan2(-flat.x, flat.y)
    reach, rise = flat.length, wrist.z - (base.z + C.TURNTABLE[1] + 0.03 + C.SHOULDER_HEIGHT)
    span = sqrt(reach * reach + rise * rise)
    if span >= REACH * 0.995:
        raise ValueError(f"target {tuple(round(v, 3) for v in grip)} is out of reach ({span:.3f} of {REACH:.3f})")
    lift = atan2(rise, reach) + acos((C.UPPER_ARM ** 2 + span ** 2 - C.FOREARM ** 2) / (2 * C.UPPER_ARM * span))
    elbow = Vector((C.UPPER_ARM * cos(lift), C.UPPER_ARM * sin(lift)))
    fore = atan2(rise - elbow.y, reach - elbow.x)
    shoulder = pi / 2 - lift
    return Pose(yaw, shoulder, lift - fore, pi / 2 + fore)


def _mesh_part(name, build, coll, parent, material, bevel, location=(0, 0, 0), segments=3):
    bm = bmesh.new()
    build(bm)
    obj = new_object(name, mesh_from_bm(name, bm), coll, parent=parent, location=location)
    set_material(obj, material)
    if bevel:
        add_bevel(obj, bevel, segments=segments)
    return obj


def _joint(name, coll, parent, mats, radius, length, cap=True):
    """A coral disc on the pitch axis with champagne caps either side."""
    disc = _mesh_part(name, lambda bm: bm_cylinder(bm, radius, length, ALONG_X, 44), coll, parent, mats["accent"], 0.03)
    if cap:
        _mesh_part(f"{name}_Caps", lambda bm: bm_cylinder(bm, radius * 0.48, length + 0.05, ALONG_X, 32), coll, disc, mats["metal"], 0.014)
    return disc


def _cable(name, coll, parent, mats, length):
    """A black cable looping behind the upper arm; it moves with the arm, so it never crosses a joint."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = 0.032
    curve.bevel_resolution = 4
    spline = curve.splines.new("BEZIER")
    spline.bezier_points.add(2)
    for point, co in zip(spline.bezier_points, ((0.0, -0.14, 0.22), (0.0, -0.46, length * 0.5), (0.0, -0.14, length - 0.2))):
        point.co = co
        point.handle_left_type = point.handle_right_type = "AUTO"
    obj = new_object(name, curve, coll, parent=parent)
    set_material(obj, mats["cable"])
    return obj


def _jaw(name, sign, coll, parent, mats):
    """A champagne finger with a dark pad whose face sits on the jaw's origin plane (the cube's face when closed)."""
    def finger(bm):
        bm_box(bm, (0.055, 0.15, 0.56), (sign * 0.0475, 0.0, -0.06))
        bm_box(bm, (0.16, 0.15, 0.08), (sign * 0.1, 0.0, -0.3))
    jaw = _mesh_part(name, finger, coll, parent, mats["metal"], 0.022)
    _mesh_part(f"{name}_Pad", lambda bm: bm_box(bm, (0.024, 0.13, 0.2), (sign * 0.012, 0.0, 0.0)), coll, jaw, mats["pad"], 0.008, segments=2)
    return jaw


def build(name: str, base_point: Vector, coll, rig, mats) -> dict:
    """An arm standing on `base_point` (the turntable's centre on the station roof)."""
    base = empty(f"{name}_Base", coll, location=base_point, size=0.3)
    shoulder = _mesh_part(f"{name}_Shoulder", lambda bm: (
        bm_cylinder(bm, 0.33, 0.12, Matrix.Translation((0, 0, C.TURNTABLE[1] + 0.09)), 48),
        bm_box(bm, (0.5, 0.46, 0.34), (0.0, 0.0, C.TURNTABLE[1] + 0.03 + C.SHOULDER_HEIGHT - 0.08))),
        coll, base, mats["body"], 0.08)
    pivot = C.TURNTABLE[1] + 0.03 + C.SHOULDER_HEIGHT
    upper = _mesh_part(f"{name}_UpperArm", lambda bm: bm_box(bm, (0.34, 0.36, C.UPPER_ARM), (0.0, 0.0, C.UPPER_ARM / 2)),
                       coll, shoulder, mats["body"], 0.14, location=(0.0, 0.0, pivot), segments=6)
    _joint(f"{name}_ShoulderJoint", coll, upper, mats, 0.28, 0.56)
    _cable(f"{name}_Cable", coll, upper, mats, C.UPPER_ARM)
    elbow = empty(f"{name}_Elbow", coll, parent=upper, location=(0.0, 0.0, C.UPPER_ARM), size=0.15)
    _joint(f"{name}_ElbowJoint", coll, elbow, mats, 0.25, 0.5)
    forearm = _mesh_part(f"{name}_Forearm", lambda bm: bm_box(bm, (0.3, 0.32, C.FOREARM), (0.0, 0.0, C.FOREARM / 2)),
                         coll, elbow, mats["body"], 0.12, segments=6)
    wrist = _mesh_part(f"{name}_Wrist", lambda bm: bm_cylinder(bm, 0.15, 0.38, ALONG_X, 36), coll, forearm, mats["cable"], 0.04,
                       location=(0.0, 0.0, C.FOREARM))
    root = _mesh_part(f"{name}_GripperRoot", lambda bm: (
        bm_cylinder(bm, 0.085, 0.12, Matrix.Translation((0, 0, 0.1)), 32),
        bm_cylinder(bm, 0.19, 0.07, Matrix.Translation((0, 0, 0.19)), 44),
        bm_box(bm, (C.CUBE + 2 * C.JAW_OPEN + 0.34, 0.14, 0.06), (0.0, 0.0, 0.25))), coll, wrist, mats["body"], 0.025)
    jaw_l = _jaw(f"{name}_Jaw_L", -1.0, coll, root, mats)
    jaw_r = _jaw(f"{name}_Jaw_R", 1.0, coll, root, mats)
    anchor = empty(f"{name}_GripAnchor", rig, parent=root, location=(0.0, 0.0, C.GRIP_DROP), size=0.12, kind="ARROWS")
    for jaw in (jaw_l, jaw_r):
        jaw.location.z = C.GRIP_DROP
    return {"base": base, "shoulder": shoulder, "upper": upper, "elbow": elbow, "forearm": forearm,
            "wrist": wrist, "root": root, "jaw_l": jaw_l, "jaw_r": jaw_r, "anchor": anchor, "base_point": Vector(base_point)}


def apply(arm: dict, pose: Pose, roll: float, opening: float) -> None:
    """Set one frame's pose on the arm's objects (keyed by the caller)."""
    arm["shoulder"].rotation_euler = (0.0, 0.0, pose.yaw)
    arm["upper"].rotation_euler = (-pose.shoulder, 0.0, 0.0)
    arm["elbow"].rotation_euler = (-pose.elbow, 0.0, 0.0)
    arm["wrist"].rotation_euler = (-pose.wrist, 0.0, 0.0)
    arm["root"].rotation_euler = (0.0, 0.0, roll)
    half = C.CUBE / 2 + opening
    arm["jaw_l"].location.x = -half
    arm["jaw_r"].location.x = half


def roll_for(yaw: float, cube_heading: float, near: float | None = None) -> float:
    """The gripper roll that lines the jaws up with a cube heading `cube_heading` (radians).

    The jaw axis points at yaw - roll in the world (the wrist turns the gripper
    upside down); jaws are symmetric, so any multiple of pi works, and the one
    nearest `near` keeps the wrist from spinning.
    """
    roll = yaw - cube_heading
    if near is None:
        near = 0.0
    while roll - near > pi / 2:
        roll -= pi
    while roll - near < -pi / 2:
        roll += pi
    return roll

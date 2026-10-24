"""Easing and fast keyframe writing.

Motion is computed per frame in Python and written as keys, so what renders is
exactly what was computed: no constraint or IK solver evaluates at render time.
Blender 4.4+ keeps F-curves in an action's channelbag (slotted actions); keys
are written through it in bulk.
"""

import bpy
from bpy_extras import anim_utils


def smootherstep(u: float) -> float:
    """6u^5 - 15u^4 + 10u^3: rest to rest, zero speed and acceleration at both ends (brief)."""
    u = min(max(u, 0.0), 1.0)
    return u * u * u * (u * (6.0 * u - 15.0) + 10.0)


def progress(frame: float, span: tuple[int, int]) -> float:
    """Eased progress through a (start, end) frame span: 0 before, 1 after."""
    start, end = span
    return smootherstep((frame - start) / (end - start))


def _interpolation_value(name: str) -> int:
    return bpy.types.Keyframe.bl_rna.properties["interpolation"].enum_items[name].value


def _channelbag(owner):
    """The channelbag for `owner`'s own slot, created on first use."""
    adt = owner.animation_data or owner.animation_data_create()
    if adt.action is None:
        adt.action = bpy.data.actions.new(f"{owner.name}_Action")
    if adt.action_slot is None:
        slot = adt.action.slots.new(id_type=owner.id_type, name=owner.name)
        adt.action_slot = slot
    return anim_utils.action_ensure_channelbag_for_slot(adt.action, adt.action_slot)


def write(owner, path: str, index: int, frames, values, interpolation: str = "LINEAR") -> None:
    """Replace the F-curve (path, index) on `owner` with these keys."""
    bag = _channelbag(owner)
    old = bag.fcurves.find(path, index=index)
    if old is not None:
        bag.fcurves.remove(old)
    curve = bag.fcurves.new(path, index=index)
    points = curve.keyframe_points
    points.add(len(frames))
    flat = [v for pair in zip(frames, values) for v in (float(pair[0]), float(pair[1]))]
    points.foreach_set("co", flat)
    points.foreach_set("interpolation", [_interpolation_value(interpolation)] * len(frames))
    curve.update()


def write_vector(owner, path: str, frames, vectors, interpolation: str = "LINEAR") -> None:
    """Key every component of a 3-vector property (location, rotation_euler, scale)."""
    for axis in range(3):
        write(owner, path, axis, frames, [v[axis] for v in vectors], interpolation)


def write_visibility(owner, changes: list[tuple[int, bool]]) -> None:
    """Hold visible/hidden from each (frame, visible) change on, for render and viewport."""
    frames = [f for f, _ in changes]
    hidden = [0.0 if visible else 1.0 for _, visible in changes]
    write(owner, "hide_render", 0, frames, hidden, "CONSTANT")
    write(owner, "hide_viewport", 0, frames, hidden, "CONSTANT")

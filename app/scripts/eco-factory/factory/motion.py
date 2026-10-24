"""The 12-second loop: arms, cubes, belt, shutters and gates, keyed frame by frame.

0-6 s the belt stands still: the feed arm lifts the lip's cube onto the first
stop while the receiving arm lifts the done cube off the last stop onto its
lip. 6-11 s the belt moves one pitch in two halves: into the gates, a dwell
behind closed doors where every cube becomes one step further (blank -> gear
-> branch -> stop -> done), and out again. Meanwhile the received cube rolls
into its station and the next one rolls out of the feed station, both behind
shutters. 11-12 s everything holds. Frame 720 then shows exactly what frame 0
shows: the loop is closed by construction, and `render.py` checks it by
rendering frame 720 too.
"""

from math import atan2, pi, sin

from mathutils import Matrix, Vector

from . import belt, robot
from . import config as C
from .fcurves import progress, write, write_vector, write_visibility
from .materials import GATE_PEAK

P = C.PHASES
FRAMES = list(range(C.LOOP_FRAMES + 1))
REST_Z = C.BELT_TOP + C.CUBE / 2
LIFT = Vector((0.0, 0.0, C.HOVER_LIFT))


def belt_travel(frame: float) -> float:
    """How far the belt has moved at `frame` (0 .. one pitch): half into the gates, a dwell, half out."""
    return C.PITCH / 2 * (progress(frame, C.ADVANCE_IN) + progress(frame, C.ADVANCE_OUT))


def pose_at(s: float) -> Matrix:
    """A resting cube's world matrix at belt distance `s` (straight beyond the ends)."""
    return belt.frame_at(s, REST_Z)


def heading(m: Matrix) -> float:
    """World angle of a cube's x axis (its direction of travel)."""
    return atan2(m.col[0].y, m.col[0].x)


def _lerp(a: Vector, b: Vector, u: float) -> Vector:
    return a.lerp(b, u)


def grip_path(frame: int, pick: Vector, place: Vector) -> Vector:
    """Where the grip centre is: down, grip, up, across, down, release, up, back, wait (brief's table)."""
    up_pick, up_place = pick + LIFT, place + LIFT
    steps = (("descend", up_pick, pick), ("grip", pick, pick), ("lift", pick, up_pick), ("transfer", up_pick, up_place),
             ("lower", up_place, place), ("release", place, place), ("retreat", place, up_place), ("return", up_place, up_pick))
    for phase, a, b in steps:
        if frame <= P[phase][1]:
            return _lerp(a, b, progress(frame, P[phase]))
    return up_pick


def anchor_matrix(arm: dict, pose: robot.Pose, roll: float) -> Matrix:
    """The grip anchor's world matrix for a pose: the arm's chain, multiplied out."""
    pivot = C.TURNTABLE[1] + 0.03 + C.SHOULDER_HEIGHT
    return (Matrix.Translation(arm["base_point"]) @ Matrix.Rotation(pose.yaw, 4, "Z") @ Matrix.Translation((0, 0, pivot))
            @ Matrix.Rotation(-pose.shoulder, 4, "X") @ Matrix.Translation((0, 0, C.UPPER_ARM)) @ Matrix.Rotation(-pose.elbow, 4, "X")
            @ Matrix.Translation((0, 0, C.FOREARM)) @ Matrix.Rotation(-pose.wrist, 4, "X") @ Matrix.Rotation(roll, 4, "Z")
            @ Matrix.Translation((0, 0, C.GRIP_DROP)))


def _unwrap(angle: float, near: float) -> float:
    while angle - near > pi:
        angle -= 2 * pi
    while angle - near < -pi:
        angle += 2 * pi
    return angle


def animate_arm(arm: dict, pick: Matrix, place: Matrix) -> list[Matrix]:
    """Key the arm for the loop; returns the grip anchor's world matrix at every frame."""
    base = arm["base_point"]
    first, last = robot.solve(base, pick.translation), robot.solve(base, place.translation)
    roll_pick = robot.roll_for(first.yaw, heading(pick))
    # the jaws may hold the cube either way round (0 or pi); keep that, so it lands with its symbol facing out
    flip = round(((heading(pick) - (first.yaw - roll_pick)) % (2 * pi)) / pi) % 2 * pi
    roll_place = _unwrap(last.yaw - heading(place) + flip, roll_pick)
    channels = {k: [] for k in ("yaw", "shoulder", "elbow", "wrist", "roll", "open")}
    anchors, yaw = [], first.yaw
    for frame in FRAMES:
        pose = robot.solve(base, grip_path(frame, pick.translation, place.translation))
        pose.yaw = yaw = _unwrap(pose.yaw, yaw)
        roll = roll_pick + (roll_place - roll_pick) * (progress(frame, P["transfer"]) - progress(frame, P["return"]))
        closing, opening = progress(frame, P["grip"]), progress(frame, P["release"])
        channels["open"].append(C.JAW_OPEN * (1.0 - closing + opening))
        for key, value in (("yaw", pose.yaw), ("shoulder", pose.shoulder), ("elbow", pose.elbow), ("wrist", pose.wrist), ("roll", roll)):
            channels[key].append(value)
        anchors.append(anchor_matrix(arm, pose, roll))
    write(arm["shoulder"], "rotation_euler", 2, FRAMES, channels["yaw"])
    write(arm["upper"], "rotation_euler", 0, FRAMES, [-v for v in channels["shoulder"]])
    write(arm["elbow"], "rotation_euler", 0, FRAMES, [-v for v in channels["elbow"]])
    write(arm["wrist"], "rotation_euler", 0, FRAMES, [-v for v in channels["wrist"]])
    write(arm["root"], "rotation_euler", 2, FRAMES, channels["roll"])
    write(arm["jaw_l"], "location", 0, FRAMES, [-(C.CUBE / 2 + v) for v in channels["open"]])
    write(arm["jaw_r"], "location", 0, FRAMES, [C.CUBE / 2 + v for v in channels["open"]])
    return anchors


def carried(rest_before: Matrix, anchors: list[Matrix]) -> dict[int, Matrix]:
    """A cube held from the grip's contact frame to the release frame, keeping its world transform at the hand-over."""
    contact, release = P["grip"][1], P["release"][0]
    offset = anchors[contact].inverted() @ rest_before
    return {f: anchors[f] @ offset for f in range(contact, release + 1)}


def key_cube(cube: dict, matrices: list[Matrix]) -> None:
    """Key a cube's carrier from one world matrix per frame (eulers kept continuous)."""
    locations, rotations, previous = [], [], None
    for m in matrices:
        euler = m.to_euler("XYZ", previous) if previous is not None else m.to_euler("XYZ")
        locations.append(m.translation.copy())
        rotations.append(euler)
        previous = euler
    write_vector(cube["carrier"], "location", FRAMES, locations)
    write_vector(cube["carrier"], "rotation_euler", FRAMES, rotations)


def swap_states(cube: dict) -> None:
    """Show the first state until the swap frame (cube hidden in its gate), the second after."""
    for obj in cube["before"]:
        write_visibility(obj, [(0, True), (C.SWAP_FRAME, False)])
    for obj in cube["after"]:
        write_visibility(obj, [(0, False), (C.SWAP_FRAME, True)])


def _slide(frame: int, span, a: Matrix, b: Matrix) -> Matrix:
    u = progress(frame, span)
    m = a.copy()
    m.translation = a.translation.lerp(b.translation, u)
    return m


def cube_tracks(stations: dict, anchors: dict) -> dict[str, list[Matrix]]:
    """Every cube's world matrix at every frame."""
    feed, receive = stations["left"]["station"], stations["right"]["station"]
    lip_l, lip_r = feed.lip_matrix(), receive.lip_matrix()
    inside_l, inside_r = feed.chamber_matrix(), receive.chamber_matrix()
    first, last = belt.stop(0), belt.stop(C.STATIONS_ON_BELT - 1)
    held_l, held_r = carried(lip_l, anchors["left"]), carried(pose_at(last), anchors["right"])
    contact = P["grip"][1]
    release = P["release"][0]
    tracks = {}
    tracks["Cube_Feed"] = [lip_l if f < contact else held_l[f] if f <= release else pose_at(first + belt_travel(f)) for f in FRAMES]
    for k, name in enumerate(("Cube_Gear", "Cube_Branch", "Cube_Stop"), start=1):
        tracks[name] = [pose_at(belt.stop(k) + belt_travel(f)) for f in FRAMES]
    tracks["Cube_Done"] = [pose_at(last) if f < contact else held_r[f] if f <= release else _slide(f, C.RECEIVE_SLIDE, lip_r, inside_r) for f in FRAMES]
    tracks["Cube_Waiting"] = [_slide(f, C.FEED_SLIDE, inside_l, lip_l) for f in FRAMES]
    tracks["Cube_Next"] = [inside_l for _ in FRAMES]
    return tracks


def _roll(obj, axis: int, closing, opening) -> None:
    """A door or shutter: shut (scale 1) from `closing` to `opening`, rolled up and hidden otherwise."""
    rolled = 0.02
    values = [rolled + (1.0 - rolled) * (progress(f, closing) - progress(f, opening)) for f in FRAMES]
    write(obj, "scale", axis, FRAMES, values)
    write_visibility(obj, [(0, False), (closing[0], True), (opening[1] + 1, False)])


def animate_shutters(stations: dict, doors: list) -> None:
    """The stations' shutters (z is their up axis) and the gates' doors (y is up in a gate's section frame)."""
    for side in ("left", "right"):
        _roll(stations[side]["shutter"], 2, C.SHUTTER_CLOSE, C.SHUTTER_OPEN)
    for door in doors:
        _roll(door, 1, C.GATE_DOORS_CLOSE, C.GATE_DOORS_OPEN)


def animate_belt(parts: dict) -> None:
    """One angle for the whole belt, and each slat shown only on the visible run."""
    write(parts["carrier"], "rotation_euler", 2, FRAMES, [belt_travel(f) / belt.R for f in FRAMES])
    for obj, s0 in parts["slats"]:
        changes, shown = [], None
        for f in FRAMES:
            visible = 0.0 <= s0 + belt_travel(f) <= belt.LENGTH
            if visible != shown:
                changes.append((f, visible))
                shown = visible
        write_visibility(obj, changes)


def animate_gates(socket) -> None:
    """The gates' arrows brighten while the cubes are inside them, then settle (a status pulse, no flicker)."""
    base = socket.default_value
    span = C.GATE_PULSE
    for f in range(span[0] - 1, span[1] + 2):
        u = min(max((f - span[0]) / (span[1] - span[0]), 0.0), 1.0)
        socket.default_value = base + (GATE_PEAK - base) * sin(pi * u) ** 2
        socket.keyframe_insert("default_value", frame=f)
    socket.default_value = base


def build(arms: dict, cubes: dict, stations: dict, belt_parts: dict, gate_socket) -> dict:
    """Key the whole loop; returns facts for the build report."""
    s_first, s_last = belt.stop(0), belt.stop(C.STATIONS_ON_BELT - 1)
    feed, receive = stations["left"]["station"], stations["right"]["station"]
    anchors = {
        "left": animate_arm(arms["left"], feed.lip_matrix(), pose_at(s_first)),
        "right": animate_arm(arms["right"], pose_at(s_last), receive.lip_matrix()),
    }
    for name, matrices in cube_tracks(stations, anchors).items():
        key_cube(cubes[name], matrices)
    for name in ("Cube_Feed", "Cube_Gear", "Cube_Branch", "Cube_Stop"):
        swap_states(cubes[name])
    hide_at = C.SHUTTER_CLOSE[1] + 7
    for obj in [cubes["Cube_Done"]["carrier"], *cubes["Cube_Done"]["always"]]:
        write_visibility(obj, [(0, True), (hide_at, False)])
    for obj in [cubes["Cube_Next"]["carrier"], *cubes["Cube_Next"]["always"]]:
        write_visibility(obj, [(0, False), (hide_at, True)])
    animate_shutters(stations, belt_parts["doors"])
    animate_belt(belt_parts)
    animate_gates(gate_socket)
    return {"anchor_drift": _drift(anchors)}


def _drift(anchors: dict) -> float:
    """How far the computed anchor is from the frame-720 one (0: the arm's loop closes)."""
    return max((a[0].translation - a[-1].translation).length for a in anchors.values())

"""Every number the factory is built from, in one place.

Units are Blender metres, scaled to the task cube (0.6, `scene_spec.json`). The
spec's values are starting points; the ones changed here were changed so the
parts clear each other (each change says why). Angles are degrees unless a name
says otherwise. Frames are 0-based at 60 fps: the loop is frames 0..719 and
frame 720 is the validation frame that must equal frame 0.
"""

import json
from math import radians
from pathlib import Path

SCENE_NAME = "UwU Automation Factory"
COLLECTIONS = ("LOGO", "CONVEYOR", "ROBOT_LEFT", "ROBOT_RIGHT", "TASK_BOXES", "RIG", "LIGHTS", "CAMERAS", "HELPERS")

# --- the task cube -----------------------------------------------------------
CUBE = 0.6
CUBE_BEVEL = 0.07  # spec says 0.035; at hero size that edge disappears, the reference cubes are visibly soft
SYMBOL_DEPTH = 0.035
SYMBOL_SIZE = 0.36  # the symbol's span on a 0.6 face, as in the reference boxes

# --- the belt: one circular arc in front of the logo, travelling left to right --
BELT_ARC = 160.0  # degrees of arc, centred on the front (270); the radius follows from the stops it must hold
BELT_MARGIN = 0.55  # belt beyond the first and last stop (the end caps sit there)
BELT_WIDTH = 0.86  # clear width; spec says 1.0, but every gate spans it, and 0.13 either side of a cube is enough
BELT_TOP = 0.46  # top of the slats
SLAT_SPACING = 0.2
SLAT_WIDTH = 0.17
SLAT_THICKNESS = 0.05
PITCH = 1.6  # spec suggested 1.1; a processing gate (0.8 long) plus clearance has to fit between two cubes
STATIONS_ON_BELT = 5
BRIDGE_LENGTH = 0.8
BRIDGE_CLEAR = 0.68  # inside height above the belt: cube + 0.08
BRIDGE_WALL = 0.1
BRIDGE_ROOF = 0.1
BRIDGE_ROUND = 0.11  # bevel: a soft arch, not a crate
RAIL_OUTER = (0.12, 0.6)  # thickness, top height
CURB_INNER = (0.14, 0.54)
HOUSING_BOTTOM = 0.12
FOOT = (0.11, 0.12)  # radius, height
END_CAP_LENGTH = 0.3  # covers each belt end, where slats appear and disappear; shorter than the gap to the first cube

# --- the stations at both sides (feed on the left, receiving on the right) ------
# each faces the first (or last) stop along a bearing a little towards the camera, so its arm is seen side-on
STATION_BEARING = -15.0  # direction from the left station to the first stop; the right one is its mirror
DOOR_TO_STOP = 1.6  # doorway plane to the stop's centre, along the bearing (lip + clearance over the rail)
LIP_LENGTH = 0.72
LIP_WIDTH = 0.92
STATION_DEPTH = 1.15
STATION_WIDTH = 1.3
STATION_TOP = 1.32
DOOR_WIDTH = 0.8
DOOR_TOP = 1.12
CHAMBER_DEPTH = 0.86

# --- the arms -----------------------------------------------------------------
TURNTABLE = (0.36, 0.1)  # radius, height
ARM_AXIS_INSET = 0.4  # the arm's axis behind the station's front face: the turntable stays on the roof
SHOULDER_HEIGHT = 0.3  # shoulder pivot above the station top
UPPER_ARM = 1.1  # with the forearm: 2.2 of reach, the first belt stop at ~90% of it
FOREARM = 1.1
GRIP_DROP = 0.5  # wrist pivot to the grip centre
JAW_OPEN = 0.12  # extra gap per jaw when open
HOVER_LIFT = 0.62  # how far a carried cube rises above where it rests

# --- logo ---------------------------------------------------------------------
LOGO_WIDTH = 7.4
LOGO_DEPTH = 0.42
LOGO_BEVEL = 0.07
LOGO_X = -0.8  # left of centre: the receiving arm works where the star would otherwise be, and the star must show (brief)
LOGO_Y = 0.42  # front face, behind the whole conveyor and the stations' backs (as in the reference)
LOGO_Z = -0.3  # its base hides behind the belt, so the mark rises from behind the line

# --- camera -------------------------------------------------------------------
CAMERA_ELEVATION = 30.0
FRAME_MARGIN = 0.1  # 8-12% (brief)

# --- time ---------------------------------------------------------------------
FPS = 60
LOOP_FRAMES = 720
PHASES = {  # the brief's table, in frames
    "descend": (0, 48),
    "grip": (48, 72),
    "lift": (72, 126),
    "transfer": (126, 210),
    "lower": (210, 240),
    "release": (240, 261),
    "retreat": (261, 306),
    "return": (306, 360),
    "advance": (360, 660),
    "settle": (660, 720),
}
# the advance runs in two halves: into the gates, a processing dwell behind closed doors, out of the gates.
# On the arc's ends a gate's mouth faces the camera, so only a closed door hides a cube changing colour.
ADVANCE_IN = (360, 480)
GATE_DOORS_CLOSE = (480, 495)
GATE_DOORS_OPEN = (540, 555)
ADVANCE_OUT = (555, 660)
SWAP_FRAME = 517  # doors shut, every moving cube centred in its gate
GATE_PULSE = (495, 540)
RECEIVE_SLIDE = (372, 462)
SHUTTER_CLOSE = (468, 498)
SHUTTER_OPEN = (600, 630)
FEED_SLIDE = (372, 462)

# --- moods ----------------------------------------------------------------------
# Each mood's colours, finishes and lights live in moods/<name>.json (palettes started from
# scene_spec.json and were tuned on renders). A render is stamped with its own mood's file only,
# so tuning Dark never makes the White hero stale (render.py, still.test.ts).
MOODS_DIR = Path(__file__).resolve().parent / "moods"
MOOD_NAMES = ("white", "dark")


def mood(name: str) -> dict:
    """One mood's data: palette, world, finish per role, lights."""
    if name not in MOOD_NAMES:
        raise ValueError(f"unknown mood {name!r}; expected one of {MOOD_NAMES}")
    return json.loads((MOODS_DIR / f"{name}.json").read_text(encoding="utf-8"))


# --- render -------------------------------------------------------------------
HERO_SIZE = 2400
SEQUENCE_SIZE = 1120


def deg(value: float) -> float:
    """Degrees to radians, named so call sites read as geometry."""
    return radians(value)

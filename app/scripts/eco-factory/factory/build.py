"""Build the whole factory into a scene of its own, from nothing, every time.

`build()` deletes only what an earlier build made (every datablock it creates
is tagged `uwu_factory`), so it can run again and again in a file that holds
other work. Run it in Blender's UI or through MCP (`run.py`), or headless
through `render.py`.
"""

import bpy

from . import belt, boxes, logo, materials, motion, robot, stage, station
from . import config as C
from .util import ensure_collection

TAG = "uwu_factory"
# each cube's states across one loop; see motion.py for where each one travels
CUBES = (
    ("Cube_Feed", ["blank", "gear"]),
    ("Cube_Gear", ["gear", "branch"]),
    ("Cube_Branch", ["branch", "stop"]),
    ("Cube_Stop", ["stop", "check"]),
    ("Cube_Done", ["check"]),
    ("Cube_Waiting", ["blank"]),
    ("Cube_Next", ["blank"]),
)
FRAMING_FRAMES = (0, 48, 100, 126, 168, 210, 240, 300, 400, 510, 600)
DATA_KINDS = ("objects", "meshes", "curves", "lights", "cameras", "actions", "collections")


def _clear_previous() -> None:
    scene = bpy.data.scenes.get(C.SCENE_NAME)
    if scene is not None:
        bpy.data.scenes.remove(scene)
    for kind in DATA_KINDS:
        store = getattr(bpy.data, kind)
        for block in [b for b in store if b.get(TAG)]:
            store.remove(block)


def _tag_new(before: dict) -> None:
    """Tag every datablock this build added, so the next build can remove exactly these."""
    for kind in DATA_KINDS:
        for block in getattr(bpy.data, kind):
            if block.as_pointer() not in before[kind]:
                block[TAG] = True


def _layer_collection(layer, collection):
    """The view layer's entry for `collection` (names can carry .001 suffixes; the datablock cannot)."""
    if layer.collection == collection:
        return layer
    for child in layer.children:
        found = _layer_collection(child, collection)
        if found is not None:
            return found
    return None


def _parts(scene, mood: str) -> dict:
    colls = {name: ensure_collection(name, scene.collection) for name in C.COLLECTIONS}
    masters = ensure_collection("MASTERS", colls["TASK_BOXES"])
    mats = materials.build_materials()
    materials.apply_mood(mats, mood)
    logo_parts = logo.build(colls["LOGO"], mats)
    belt_parts = belt.build(colls["CONVEYOR"], colls["RIG"], mats)
    stations = {side: station.build(side, colls["CONVEYOR"], colls["HELPERS"], mats) for side in ("left", "right")}
    arms = {side: robot.build(f"Arm{side.title()}", stations[side]["station"].arm_base(), colls[f"ROBOT_{side.upper()}"], colls["RIG"], mats)
            for side in ("left", "right")}
    meshes = boxes.build_masters(masters, mats)
    cubes = {name: boxes.make_cube(name, states, colls["TASK_BOXES"], meshes, mats) for name, states in CUBES}
    return {"colls": colls, "masters": masters, "mats": mats, "logo": logo_parts, "belt": belt_parts,
            "stations": stations, "arms": arms, "cubes": cubes}


def build(mood: str = "white", engine: str = "BLENDER_EEVEE", size: int = C.HERO_SIZE, samples: int = 64) -> dict:
    """The factory, animated and lit, in its own scene; returns a short report."""
    _clear_previous()
    before = {kind: {b.as_pointer() for b in getattr(bpy.data, kind)} for kind in DATA_KINDS}
    # never switch the window's scene from here: done from MCP's timer, it took Blender down (ISSUES ME-39)
    scene = bpy.data.scenes.new(C.SCENE_NAME)
    parts = _parts(scene, mood)
    report = motion.build(parts["arms"], parts["cubes"], parts["stations"], parts["belt"], materials.gate_emission_socket(parts["mats"]))
    camera = stage.build_camera(parts["colls"]["CAMERAS"])
    scene.camera = camera
    lights = stage.build_lights(parts["colls"]["LIGHTS"])
    stage.ensure_world(scene)
    stage.set_mood(scene, parts["mats"], lights, mood)
    report["engine"] = stage.configure_render(scene, engine, size, samples)
    scene.frame_start, scene.frame_end = 0, C.LOOP_FRAMES - 1
    _layer_collection(scene.view_layers[0].layer_collection, parts["masters"]).exclude = True
    for name in ("HELPERS", "RIG"):
        parts["colls"][name].hide_render = True
    report.update(stage.frame_camera(scene, camera, FRAMING_FRAMES))
    report["objects"] = len(scene.objects)
    report["logo_height"] = round(parts["logo"]["height"], 3)
    _tag_new(before)
    scene["uwu_lights"] = list(lights.keys())
    return report


def switch_mood(mood: str) -> None:
    """White <-> Dark on the built scene: materials, lights, world (geometry untouched)."""
    scene = bpy.data.scenes[C.SCENE_NAME]
    mats = materials.build_materials()
    lights = {name: bpy.data.objects[name] for name in scene["uwu_lights"]}
    stage.set_mood(scene, mats, lights, mood)

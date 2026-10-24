"""Camera, lights, world and render settings, and the White/Dark switch for them.

The hero camera is fixed and orthographic, slightly above the front (brief), and
frames every part over every sampled frame with a 10% margin, so nothing the
arms do leaves the picture. Lights are a soft key, a fill and a rim; Dark keeps
the same rig and changes only colours and strengths.
"""

from math import cos, radians, sin

import bpy
import numpy as np
from mathutils import Vector

from . import config as C
from .materials import apply_mood
from .util import hex_color, new_object, scene_depsgraph

LIGHTS = {  # name: (location, size); each mood's file gives its watts and colour
    "Factory_Key": ((-6.5, -9.0, 10.0), 6.0),
    "Factory_Fill": ((8.0, -7.5, 4.5), 8.0),
    "Factory_Rim": ((3.0, 7.0, 8.5), 5.0),
}
VIEW_TRANSFORMS = ("Khronos PBR Neutral", "AgX", "Standard")


def build_camera(coll):
    data = bpy.data.cameras.new("Factory_HeroCamera")
    data.type = "ORTHO"
    data.clip_start, data.clip_end = 0.1, 200.0
    camera = new_object("Factory_HeroCamera", data, coll, rotation=(radians(90.0 - C.CAMERA_ELEVATION), 0.0, 0.0))
    return camera


def _axes():
    el = radians(C.CAMERA_ELEVATION)
    return Vector((1.0, 0.0, 0.0)), Vector((0.0, sin(el), cos(el))), Vector((0.0, cos(el), -sin(el)))


def frame_camera(scene, camera, frames) -> dict:
    """Fit the orthographic camera to every rendered part over `frames`, with the configured margin."""
    right, up, view = _axes()
    lo, hi = [1e9, 1e9], [-1e9, -1e9]
    who = ["", "", "", ""]  # which object sets each edge: left, bottom, right, top
    layer = scene.view_layers[0]
    for frame in frames:
        scene.frame_set(frame)
        depsgraph = scene_depsgraph(scene)
        for obj in scene.objects:
            if obj.type not in {"MESH", "CURVE"} or obj.hide_render or not obj.visible_get(view_layer=layer):
                continue
            evaluated = obj.evaluated_get(depsgraph)
            points = _points(evaluated)
            if len(points) == 0:
                continue
            matrix = np.array(evaluated.matrix_world)
            world = points @ matrix[:3, :3].T + matrix[:3, 3]
            for axis, direction in enumerate((right, up)):
                values = world @ np.array(direction)
                if values.min() < lo[axis]:
                    lo[axis], who[axis] = float(values.min()), obj.name
                if values.max() > hi[axis]:
                    hi[axis], who[axis + 2] = float(values.max()), obj.name
    extent = max(hi[0] - lo[0], hi[1] - lo[1])
    camera.data.ortho_scale = extent / (1.0 - 2.0 * C.FRAME_MARGIN)
    camera.location = right * (lo[0] + hi[0]) / 2 + up * (lo[1] + hi[1]) / 2 - view * 40.0
    scene.frame_set(0)
    return {"extent": round(extent, 3), "ortho_scale": round(camera.data.ortho_scale, 3), "edges": who,
            "width": round(hi[0] - lo[0], 3), "height": round(hi[1] - lo[1], 3)}


def _points(evaluated) -> np.ndarray:
    """An object's evaluated vertices: bounding boxes of rotated parts overshoot the frame."""
    mesh = evaluated.to_mesh()
    flat = np.empty(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get("co", flat)
    evaluated.to_mesh_clear()
    return flat.reshape(-1, 3)


def build_lights(coll) -> dict:
    lights = {}
    target = Vector((0.0, -1.6, 1.4))
    for name, (where, size) in LIGHTS.items():
        data = bpy.data.lights.new(name, "AREA")
        data.shape = "DISK"
        data.size = size
        obj = new_object(name, data, coll, location=where)
        obj.rotation_euler = (target - Vector(where)).to_track_quat("-Z", "Y").to_euler()
        lights[name] = obj
    return lights


def set_mood(scene, materials, lights, mood: str) -> None:
    """White or Dark: materials, light colours and strengths, world."""
    apply_mood(materials, mood)
    data = C.mood(mood)
    for name, obj in lights.items():
        energy, colour = data["lights"][name]
        obj.data.energy = energy
        obj.data.color = hex_color(colour)[:3]
    world = scene.world
    background = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    background.inputs["Color"].default_value = hex_color(data["world"]["colour"])
    background.inputs["Strength"].default_value = data["world"]["strength"]
    scene["uwu_mood"] = mood


def ensure_world(scene) -> None:
    world = bpy.data.worlds.get("UwU Factory World") or bpy.data.worlds.new("UwU Factory World")
    world.use_nodes = True
    scene.world = world


def configure_render(scene, engine: str, size: int, samples: int) -> str:
    """Transparent PNG renders; returns the engine actually set."""
    try:
        scene.render.engine = engine
    except TypeError as error:
        raise ValueError(f"engine {engine!r} is not available here: {error}") from error
    render = scene.render
    render.resolution_x = render.resolution_y = size
    render.resolution_percentage = 100
    render.film_transparent = True
    render.fps = C.FPS
    render.image_settings.file_format = "PNG"
    render.image_settings.color_mode = "RGBA"
    render.image_settings.color_depth = "8"
    for name in VIEW_TRANSFORMS:
        try:
            scene.view_settings.view_transform = name
            break
        except TypeError:
            continue
    scene.view_settings.look = "None"
    if engine == "CYCLES":
        _cycles(scene, samples)
    else:
        _eevee(scene, samples)
    return scene.render.engine


def _cycles(scene, samples: int) -> None:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
            prefs.refresh_devices()
            break
        except TypeError:
            continue
    for device in prefs.devices:
        device.use = device.type != "CPU"
    scene.cycles.device = "GPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.film_transparent_glass = False
    scene.cycles.max_bounces = 8


def _eevee(scene, samples: int) -> None:
    eevee = scene.eevee
    eevee.taa_render_samples = samples
    eevee.use_raytracing = True
    eevee.ray_tracing_method = "SCREEN"
    eevee.use_shadows = True
    eevee.shadow_ray_count = 2
    eevee.shadow_step_count = 8
    eevee.use_fast_gi = True

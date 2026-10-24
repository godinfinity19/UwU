"""Small builders the factory's parts share: collections, meshes, curves, materials.

Everything is built from data with bmesh and curve datablocks, never with
operators, so a build works the same in Blender's UI, through MCP and in a
background render, and never depends on what is selected.
"""

from math import cos, sin

import bmesh
import bpy
from mathutils import Matrix, Vector

BEVEL_ANGLE = 0.6  # radians: edges sharper than ~34 degrees get the rounded profile


def srgb_to_linear(channel: float) -> float:
    """Node colours are linear; the palette is written as sRGB hex like the brief."""
    return channel / 12.92 if channel <= 0.04045 else ((channel + 0.055) / 1.055) ** 2.4


def hex_color(value: str, alpha: float = 1.0) -> tuple[float, float, float, float]:
    """'#F4EEE6' -> a linear RGBA tuple for a shader input."""
    value = value.lstrip("#")
    r, g, b = (int(value[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), alpha)


def ensure_collection(name: str, parent: bpy.types.Collection) -> bpy.types.Collection:
    """The named child collection of `parent`, created if missing."""
    for child in parent.children:
        if child.name == name or child.name.split(".")[0] == name:
            return child
    coll = bpy.data.collections.new(name)
    parent.children.link(coll)
    return coll


def new_object(name: str, data, coll: bpy.types.Collection, parent=None, location=(0, 0, 0), rotation=(0, 0, 0)):
    """An object linked into `coll`, optionally parented, placed in its parent's space."""
    obj = bpy.data.objects.new(name, data)
    coll.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    obj.location = location
    obj.rotation_euler = rotation
    return obj


def empty(name: str, coll, parent=None, location=(0, 0, 0), rotation=(0, 0, 0), size: float = 0.2, kind: str = "PLAIN_AXES"):
    """A non-rendering helper object: joints, anchors, carriers."""
    obj = new_object(name, None, coll, parent, location, rotation)
    obj.empty_display_type = kind
    obj.empty_display_size = size
    return obj


def mesh_from_bm(name: str, bm: bmesh.types.BMesh, smooth: bool = True) -> bpy.types.Mesh:
    """Write a bmesh into a new mesh datablock and free it."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        mesh.shade_smooth()
    return mesh


def bm_box(bm, size, center=(0, 0, 0)) -> None:
    """An axis-aligned box of `size` (x, y, z) around `center`."""
    matrix = Matrix.Translation(center) @ Matrix.Diagonal((*size, 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=matrix)


def bm_cylinder(bm, radius: float, depth: float, matrix=None, segments: int = 40) -> None:
    """A capped cylinder along the local Z axis, centred on `matrix`."""
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments, radius1=radius, radius2=radius,
                          depth=depth, matrix=matrix or Matrix())


def bm_prism(bm, points, depth: float, matrix=None) -> None:
    """A 2D polygon (x, y) extruded `depth` along local +Z, then moved by `matrix`."""
    matrix = matrix or Matrix()
    verts = [bm.verts.new(matrix @ Vector((x, y, 0.0))) for x, y in points]
    face = bm.faces.new(verts)
    extruded = bmesh.ops.extrude_face_region(bm, geom=[face])
    moved = [g for g in extruded["geom"] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=moved, vec=matrix.to_3x3() @ Vector((0.0, 0.0, depth)))


def bm_arc_block(bm, r_in: float, r_out: float, t0: float, t1: float, z0: float, z1: float, steps: int) -> None:
    """A block that follows a circular arc around the origin (angles in radians)."""
    rings = []
    for i in range(steps + 1):
        t = t0 + (t1 - t0) * i / steps
        c, s = cos(t), sin(t)
        rings.append([bm.verts.new((r * c, r * s, z)) for r, z in ((r_in, z0), (r_out, z0), (r_out, z1), (r_in, z1))])
    for a, b in zip(rings, rings[1:]):
        for k in range(4):
            bm.faces.new((a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])


def add_bevel(obj, width: float, segments: int = 4, angle: float = BEVEL_ANGLE):
    """Round the hard edges without touching curved runs; hardened normals keep flat faces flat."""
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = angle
    mod.harden_normals = True
    mod.use_clamp_overlap = True
    return mod


def set_material(obj, material) -> None:
    """One material on the object's data (slot 0), replacing what was there."""
    data = obj.data
    if len(data.materials) == 0:
        data.materials.append(material)
    else:
        data.materials[0] = material


def curve_shape(name: str, loops, extrude: float, bevel: float, coll, resolution: int = 3):
    """A filled 2D curve from closed polylines (holes by even-odd), extruded and bevelled."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "2D"
    curve.fill_mode = "BOTH"
    curve.extrude = extrude
    curve.bevel_depth = bevel
    curve.bevel_resolution = resolution
    for loop in loops:
        spline = curve.splines.new("POLY")
        spline.points.add(len(loop) - 1)
        for point, (x, y) in zip(spline.points, loop):
            point.co = (x, y, 0.0, 1.0)
        spline.use_cyclic_u = True
        spline.use_smooth = True
    return new_object(name, curve, coll)


def scene_depsgraph(scene):
    """The scene's own evaluated graph, brought up to date (never the window's: that may be another scene)."""
    layer = scene.view_layers[0]
    layer.update()
    return layer.depsgraph


def bake_to_mesh(obj, name: str) -> bpy.types.Mesh:
    """The evaluated geometry of `obj` (curve or modifiers) as a plain mesh datablock."""
    depsgraph = scene_depsgraph(obj.users_scene[0])
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph), preserve_all_data_layers=True, depsgraph=depsgraph)
    mesh.name = name
    return mesh


def join_meshes(name: str, meshes) -> bpy.types.Mesh:
    """Several meshes as one datablock (overlapping solids render fine)."""
    bm = bmesh.new()
    for mesh in meshes:
        bm.from_mesh(mesh)
    joined = bpy.data.meshes.new(name)
    bm.to_mesh(joined)
    bm.free()
    return joined


def remove_object(obj) -> None:
    """Delete an object and, when nothing else uses it, its data."""
    data = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    if data is not None and data.users == 0:
        if isinstance(data, bpy.types.Mesh):
            bpy.data.meshes.remove(data)
        elif isinstance(data, bpy.types.Curve):
            bpy.data.curves.remove(data)


def frame_matrix(origin, x_axis, z_axis=(0.0, 0.0, 1.0)) -> Matrix:
    """A world matrix from an origin and two axes (x along the path, z up)."""
    x = Vector(x_axis).normalized()
    z = Vector(z_axis).normalized()
    y = z.cross(x).normalized()
    x = y.cross(z).normalized()
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = Vector(origin)
    return m

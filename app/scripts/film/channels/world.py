"""CHANNELS: the clay world, built from code (Blender 5.2, Cycles).

    blender -b --factory-startup -P world.py -- build <out.blend>
    blender -b <scene.blend> -P world.py -- render <shot> <pass[,pass]> <out_dir> [--preview] [--gpu] [--samples N]

The island is the UwUMat9 mark (its traced outline) as a slab of raw terracotta; the star in its
cheek is a lake of light, and channels carved into the clay carry that light to five lives. Every
liquid surface carries a `flow` attribute: its distance from the lake along the channels, in
metres. The `flow` pass writes it (red, premultiplied) and its coverage (green) through a material
override, so the comp can animate the light arriving from one lit and one unlit render.
"""
import json
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector, kdtree, noise

HERE = Path(__file__).resolve().parent
ASSETS = HERE.parent / "assets"            # fetched by ../fetch_assets.py, kept out of git
OUTLINE = str(HERE.parents[1] / "eco-factory" / "logo_outline.json")
HDRI = str(ASSETS / "brown_photostudio_02_2k.exr")
FONT = str(ASSETS / "IBMPlexSansArabic-SemiBold.ttf")

W = 0.60            # island width, metres
Y_CENTER = 0.486    # half the outline's height (aspect 0.972): the island is centred on the origin
TOP = 0.035         # island top surface
VOXEL = 0.001       # remesh voxel: grooves 6 mm wide need about six vertices across
LIQUID_DROP = 0.55  # liquid level as a fraction of a groove's depth
FIRE_STRENGTH = 0.33  # the oven's fire against a night exposure: bright, never clipped
FIRE_RISE = 0.014     # metres of arrival from the fire's foot to its crown: it climbs as the front passes

rng = random.Random(7)


def P(x, y, z=0.0):
    """Normalised logo coordinates (width 1, origin bottom centre) to world metres."""
    return Vector((x * W, (y - Y_CENTER) * W, z))


# ---------------------------------------------------------------------------------------------
# Channel network (normalised coordinates). Arrival = distance from the lake along the channels.
# ---------------------------------------------------------------------------------------------
CHANNELS = [
    # name,      parent,    control points,                                                     half-width, state
    ("trunk_w", None, [(0.235, 0.205), (0.17, 0.19), (0.10, 0.15), (0.035, 0.115)], 0.003, "always"),
    ("bakery", "trunk_w", [(0.10, 0.15), (-0.02, 0.17), (-0.14, 0.16), (-0.24, 0.13), (-0.285, 0.125)], 0.0026, "always"),
    ("field", "bakery", [(-0.14, 0.16), (-0.165, 0.205), (-0.185, 0.235), (-0.185, 0.345)], 0.0022, "always"),
    ("trunk_n", None, [(0.32, 0.29), (0.285, 0.33), (0.18, 0.36), (0.085, 0.36)], 0.003, "always"),
    ("wedding", "trunk_n", [(0.285, 0.33), (0.268, 0.40), (0.252, 0.47), (0.255, 0.55), (0.285, 0.625), (0.335, 0.66)], 0.0026, "always"),
    ("south", None, [(0.32, 0.12), (0.26, 0.07), (0.16, 0.058), (0.10, 0.055)], 0.0022, "always"),
    ("new", "trunk_n", [(0.18, 0.36), (0.11, 0.415), (0.02, 0.465), (-0.075, 0.50)], 0.0024, "after"),
]
FIELD_ROWS = [0.255, 0.285, 0.315, 0.345]   # y of each irrigation row; they run west from the field header


def catmull(points, samples=28):
    pts = [Vector(p) for p in points]
    ext = [pts[0] + (pts[0] - pts[1])] + pts + [pts[-1] + (pts[-1] - pts[-2])]
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for k in range(samples):
            t = k / samples
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                              + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t))
    out.append(pts[-1])
    return out


def resample(points, step):
    a = np.array([(p.x, p.y) for p in points])
    seg = np.linalg.norm(np.diff(a, axis=0), axis=1)
    cum = np.concatenate([[0], np.cumsum(seg)])
    s = np.arange(0, cum[-1], step)
    s = np.append(s, cum[-1])
    return np.stack([np.interp(s, cum, a[:, 0]), np.interp(s, cum, a[:, 1])], axis=1), s


def build_network():
    """Each channel as world-space samples (1 mm apart) with an arrival distance per sample."""
    net = {}
    for name, parent, pts, half, state in CHANNELS:
        world = [P(*p).to_2d() for p in pts]
        xy, s = resample(catmull(world), 0.001)
        start = 0.0
        if parent:
            pxy, parr = net[parent]["xy"], net[parent]["arrival"]
            start = float(parr[np.argmin(np.linalg.norm(pxy - xy[0], axis=1))])
        net[name] = {"xy": xy, "arrival": start + s, "half": half, "state": state}
    header = net["field"]
    for k, y in enumerate(FIELD_ROWS):
        y_w = (y - Y_CENTER) * W
        x0 = float(header["xy"][np.argmin(np.abs(header["xy"][:, 1] - y_w)), 0])
        x_end = (left_edge(y) + 0.045) * W
        xy, s = resample([Vector((x0, y_w)), Vector((x_end, y_w + 0.004))], 0.001)
        start = float(header["arrival"][np.argmin(np.abs(header["xy"][:, 1] - y_w))])
        net[f"row{k}"] = {"xy": xy, "arrival": start + s, "half": 0.0015, "state": "always"}
    return net


def outline():
    return json.load(open(OUTLINE))


def left_edge(y):
    """Leftmost x of the island outline at normalised height y."""
    pts = np.array(next(c for c in outline()["contours"] if c["kind"] == "outer")["points"])
    xs = []
    for (x1, y1), (x2, y2) in zip(pts, np.roll(pts, -1, axis=0)):
        if (y1 - y) * (y2 - y) <= 0 and y1 != y2:
            xs.append(x1 + (y - y1) * (x2 - x1) / (y2 - y1))
    return min(xs)


def star_world():
    pts = next(c for c in outline()["contours"] if c["kind"] == "hole")["points"]
    return np.array([[(x) * W, (y - Y_CENTER) * W] for x, y in pts])


def signed_dist_polygon(xy, poly):
    """Signed distance from points to a closed polygon (positive inside)."""
    a, b = poly, np.roll(poly, -1, axis=0)
    d = np.full(len(xy), np.inf)
    inside = np.zeros(len(xy), bool)
    for (ax, ay), (bx, by) in zip(a, b):
        ex, ey = bx - ax, by - ay
        px, py = xy[:, 0] - ax, xy[:, 1] - ay
        t = np.clip((px * ex + py * ey) / (ex * ex + ey * ey), 0, 1)
        d = np.minimum(d, np.hypot(px - t * ex, py - t * ey))
        cond = ((ay > xy[:, 1]) != (by > xy[:, 1])) & (xy[:, 0] < (bx - ax) * (xy[:, 1] - ay) / (by - ay + 1e-12) + ax)
        inside ^= cond
    return np.where(inside, d, -d)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------------------------
def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c) + (1.0,)


def socket(node, name, kind=None, out=False):
    socks = node.outputs if out else node.inputs
    return next(s for s in socks if s.name == name and (kind is None or s.type == kind))


def clay_material(name, tone_a, tone_b, rough=0.62, sss=0.12, fine=1.0):
    """Terracotta: two tones mottled by noise, a fine grain, soft fingertip dimples, a little SSS."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt, nodes = m.node_tree, m.node_tree.nodes
    bsdf = nodes["Principled BSDF"]
    coord = nodes.new("ShaderNodeTexCoord")
    mottle = nodes.new("ShaderNodeTexNoise")
    mottle.inputs["Scale"].default_value = 22.0
    mottle.inputs["Detail"].default_value = 6.0
    nt.links.new(coord.outputs["Object"], mottle.inputs["Vector"])
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    socket(mix, "A", "RGBA").default_value = srgb(tone_a)
    socket(mix, "B", "RGBA").default_value = srgb(tone_b)
    nt.links.new(mottle.outputs["Fac"], socket(mix, "Factor", "VALUE"))
    nt.links.new(socket(mix, "Result", "RGBA", out=True), bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Subsurface Weight"].default_value = 0.0  # random-walk SSS tripled CPU render time; bump and roughness carry the clay
    bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.55, 0.35)
    bsdf.inputs["Subsurface Scale"].default_value = 0.0025
    bsdf.inputs["Specular IOR Level"].default_value = 0.35
    grain = nodes.new("ShaderNodeTexNoise")
    grain.inputs["Scale"].default_value = 900.0 * fine
    grain.inputs["Detail"].default_value = 4.0
    dimples = nodes.new("ShaderNodeTexVoronoi")
    dimples.inputs["Scale"].default_value = 140.0
    nt.links.new(coord.outputs["Object"], grain.inputs["Vector"])
    nt.links.new(coord.outputs["Object"], dimples.inputs["Vector"])
    add = nodes.new("ShaderNodeMath")
    add.operation = "MULTIPLY_ADD"
    add.inputs[1].default_value = 0.35
    nt.links.new(dimples.outputs["Distance"], add.inputs[0])
    nt.links.new(grain.outputs["Fac"], add.inputs[2])
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.22
    bump.inputs["Distance"].default_value = 0.0004
    nt.links.new(add.outputs[0], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return m


def liquid_material(name):
    """Liquid light: cream at the core, the logo's pink at the edges. LIT (0 or 1) switches it
    between an empty wet groove and the glowing water of the film."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt, nodes = m.node_tree, m.node_tree.nodes
    out = nodes["Material Output"]
    nodes.remove(nodes["Principled BSDF"])
    wet = nodes.new("ShaderNodeBsdfPrincipled")
    wet.inputs["Base Color"].default_value = srgb("#6E4632")
    wet.inputs["Roughness"].default_value = 0.18
    wet.inputs["Specular IOR Level"].default_value = 0.6
    uv = nodes.new("ShaderNodeUVMap")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(uv.outputs["UV"], sep.inputs["Vector"])
    across = nodes.new("ShaderNodeMath")          # 1 at the centre line, 0 at both edges
    across.operation = "PINGPONG"
    across.inputs[1].default_value = 0.5
    nt.links.new(sep.outputs["Y"], across.inputs[0])
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = srgb("#F2938C")
    ramp.color_ramp.elements[1].position = 0.42
    ramp.color_ramp.elements[1].color = srgb("#FFE2C2")
    e = ramp.color_ramp.elements.new(0.22)
    e.color = srgb("#F9B69E")
    scale = nodes.new("ShaderNodeMath")
    scale.operation = "MULTIPLY"
    scale.inputs[1].default_value = 2.0
    nt.links.new(across.outputs[0], scale.inputs[0])
    nt.links.new(scale.outputs[0], ramp.inputs["Fac"])
    shimmer = nodes.new("ShaderNodeTexNoise")       # moving water reads as faint variation in the glow
    shimmer.inputs["Scale"].default_value = 600.0
    shimmer.inputs["Detail"].default_value = 2.0
    gain = nodes.new("ShaderNodeMapRange")
    gain.inputs["To Min"].default_value = 0.8
    gain.inputs["To Max"].default_value = 1.15
    nt.links.new(shimmer.outputs["Fac"], gain.inputs["Value"])
    emit = nodes.new("ShaderNodeEmission")
    nt.links.new(ramp.outputs["Color"], emit.inputs["Color"])
    strength = nodes.new("ShaderNodeMath")
    strength.operation = "MULTIPLY"
    strength.inputs[1].default_value = 1.0
    strength.name = strength.label = "STRENGTH"
    core = nodes.new("ShaderNodeMapRange")        # the glow falls off toward the wet walls
    core.inputs["From Min"].default_value = 0.0
    core.inputs["From Max"].default_value = 0.75
    core.interpolation_type = "SMOOTHSTEP"
    nt.links.new(scale.outputs[0], core.inputs["Value"])
    lift = nodes.new("ShaderNodeMath")
    lift.operation = "MULTIPLY"
    nt.links.new(gain.outputs["Result"], lift.inputs[0])
    nt.links.new(core.outputs["Result"], lift.inputs[1])
    nt.links.new(lift.outputs[0], strength.inputs[0])
    nt.links.new(strength.outputs[0], emit.inputs["Strength"])
    lit = nodes.new("ShaderNodeValue")
    lit.name = lit.label = "LIT"
    lit.outputs[0].default_value = 1.0
    glow = nodes.new("ShaderNodeAddShader")
    mixs = nodes.new("ShaderNodeMixShader")
    nt.links.new(lit.outputs[0], mixs.inputs[0])
    nt.links.new(wet.outputs["BSDF"], mixs.inputs[1])
    nt.links.new(wet.outputs["BSDF"], glow.inputs[0])
    nt.links.new(emit.outputs["Emission"], glow.inputs[1])
    nt.links.new(glow.outputs["Shader"], mixs.inputs[2])
    nt.links.new(mixs.outputs["Shader"], out.inputs["Surface"])
    return m


def fire_material(name):
    """The oven's fire in the logo's light: cream at the embers, salmon and pink toward the crown,
    flame tongues from noise, and dimmer than the channels so it never clips at night. `rise`
    (0 at the fire's foot, 1 at its crown) is written per vertex by give_flow_rising; LIT switches
    it between a dark sooty oven and the fire, like the liquid."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt, nodes = m.node_tree, m.node_tree.nodes
    out = nodes["Material Output"]
    nodes.remove(nodes["Principled BSDF"])
    soot = nodes.new("ShaderNodeBsdfPrincipled")
    soot.inputs["Base Color"].default_value = srgb("#2E1E17")
    soot.inputs["Roughness"].default_value = 0.85
    rise = nodes.new("ShaderNodeAttribute")
    rise.attribute_name = "rise"
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = srgb("#FFE2C2")
    ramp.color_ramp.elements[1].color = srgb("#F2938C")
    ramp.color_ramp.elements.new(0.45).color = srgb("#F9B69E")
    nt.links.new(rise.outputs["Fac"], ramp.inputs["Fac"])
    coords = nodes.new("ShaderNodeTexCoord")
    stretch = nodes.new("ShaderNodeMapping")       # tall noise cells read as flame tongues
    stretch.inputs["Scale"].default_value = (520.0, 520.0, 150.0)
    nt.links.new(coords.outputs["Object"], stretch.inputs["Vector"])
    tongues = nodes.new("ShaderNodeTexNoise")
    tongues.inputs["Detail"].default_value = 4.0
    tongues.inputs["Distortion"].default_value = 1.5
    nt.links.new(stretch.outputs["Vector"], tongues.inputs["Vector"])
    flicker = nodes.new("ShaderNodeMapRange")
    flicker.inputs["To Min"].default_value = 0.45
    flicker.inputs["To Max"].default_value = 1.3
    nt.links.new(tongues.outputs["Fac"], flicker.inputs["Value"])
    fade = nodes.new("ShaderNodeMapRange")         # brightest at the embers, softer at the crown
    fade.inputs["To Min"].default_value = 1.0
    fade.inputs["To Max"].default_value = 0.3
    nt.links.new(rise.outputs["Fac"], fade.inputs["Value"])
    shape = nodes.new("ShaderNodeMath")
    shape.operation = "MULTIPLY"
    nt.links.new(flicker.outputs["Result"], shape.inputs[0])
    nt.links.new(fade.outputs["Result"], shape.inputs[1])
    strength = nodes.new("ShaderNodeMath")
    strength.operation = "MULTIPLY"
    strength.inputs[1].default_value = FIRE_STRENGTH
    strength.name = strength.label = "STRENGTH"
    nt.links.new(shape.outputs[0], strength.inputs[0])
    emit = nodes.new("ShaderNodeEmission")
    nt.links.new(ramp.outputs["Color"], emit.inputs["Color"])
    nt.links.new(strength.outputs[0], emit.inputs["Strength"])
    lit = nodes.new("ShaderNodeValue")
    lit.name = lit.label = "LIT"
    lit.outputs[0].default_value = 1.0
    mixs = nodes.new("ShaderNodeMixShader")
    nt.links.new(lit.outputs[0], mixs.inputs[0])
    nt.links.new(soot.outputs["BSDF"], mixs.inputs[1])
    nt.links.new(emit.outputs["Emission"], mixs.inputs[2])
    nt.links.new(mixs.outputs["Shader"], out.inputs["Surface"])
    return m


def flow_override():
    """Emission (flow, coverage, 0) from mesh attributes; everything without them is black."""
    m = bpy.data.materials.new("FLOW_PASS")
    m.use_nodes = True
    nt, nodes = m.node_tree, m.node_tree.nodes
    nodes.remove(nodes["Principled BSDF"])
    a_flow = nodes.new("ShaderNodeAttribute")
    a_flow.attribute_name = "flow"
    a_cov = nodes.new("ShaderNodeAttribute")
    a_cov.attribute_name = "liquid"
    comb = nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(a_flow.outputs["Fac"], comb.inputs["X"])
    nt.links.new(a_cov.outputs["Fac"], comb.inputs["Y"])
    emit = nodes.new("ShaderNodeEmission")
    nt.links.new(comb.outputs["Vector"], emit.inputs["Color"])
    emit.inputs["Strength"].default_value = 1.0
    nt.links.new(emit.outputs["Emission"], nodes["Material Output"].inputs["Surface"])
    return m


def paper_material():
    m = bpy.data.materials.new("Paper")
    m.use_nodes = True
    nt, nodes = m.node_tree, m.node_tree.nodes
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = srgb("#D9D1C6")
    bsdf.inputs["Roughness"].default_value = 0.85
    fib = nodes.new("ShaderNodeTexNoise")
    fib.inputs["Scale"].default_value = 300.0
    fib.inputs["Detail"].default_value = 8.0
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.08
    nt.links.new(fib.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return m


MATS = {}


def make_materials():
    MATS["clay"] = clay_material("Clay", "#9C7059", "#AD8068")
    MATS["clay_light"] = clay_material("ClayLight", "#CDB49C", "#D8C2AC", rough=0.66)
    MATS["clay_dark"] = clay_material("ClayDark", "#6E4A3A", "#7A5444", rough=0.58)
    MATS["clay_olive"] = clay_material("ClayOlive", "#6F6C4C", "#7E7A57", rough=0.6)
    MATS["opening"] = clay_material("Opening", "#2E1E17", "#3A271E", rough=0.8, sss=0.0)
    MATS["liquid"] = liquid_material("Liquid")
    MATS["liquid_new"] = liquid_material("LiquidNew")
    MATS["fire"] = fire_material("Fire")
    MATS["paper"] = paper_material()
    MATS["flow"] = flow_override()


# ---------------------------------------------------------------------------------------------
# Mesh helpers
# ---------------------------------------------------------------------------------------------
def link(obj, coll=None):
    (coll or bpy.context.scene.collection).objects.link(obj)
    return obj


def mesh_object(name, bm, mat, coll=None, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for poly in me.polygons:
            poly.use_smooth = True
    me.materials.append(mat)
    return link(bpy.data.objects.new(name, me), coll)


def soften(obj, bevel=0.0, subdiv=1, wobble=0.0):
    """Clay edges: a small bevel then subdivision; `wobble` adds a handmade unevenness."""
    if bevel:
        b = obj.modifiers.new("Bevel", "BEVEL")
        b.width, b.segments, b.limit_method = bevel, 2, "ANGLE"
    if subdiv:
        s = obj.modifiers.new("Subsurf", "SUBSURF")
        s.levels, s.render_levels = subdiv, subdiv
    if wobble:
        tex = bpy.data.textures.get("ClayWobble") or bpy.data.textures.new("ClayWobble", "CLOUDS")
        tex.noise_scale = 0.012
        d = obj.modifiers.new("Wobble", "DISPLACE")
        d.texture, d.strength, d.mid_level, d.texture_coords = tex, wobble, 0.5, "GLOBAL"
    return obj


def place(obj, loc, rot=(0, 0, 0), scale=(1, 1, 1)):
    obj.location, obj.rotation_euler, obj.scale = Vector(loc), Euler(rot), Vector(scale)
    return obj


def box(name, size, loc, rot=(0, 0, 0), mat="clay", bevel=None, wobble=0.0, coll=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    obj = place(mesh_object(name, bm, MATS[mat], coll), loc, rot)
    return soften(obj, bevel if bevel is not None else min(size) * 0.18, 1, wobble)


def cyl(name, r, h, loc, rot=(0, 0, 0), mat="clay", segs=32, bevel=None, wobble=0.0, coll=None, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=h)
    obj = place(mesh_object(name, bm, MATS[mat], coll), loc, rot)
    return soften(obj, bevel if bevel is not None else min(r, h) * 0.25, 1, wobble)


def sphere(name, r, loc, scale=(1, 1, 1), rot=(0, 0, 0), mat="clay", coll=None, segs=24):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=segs // 2, radius=r)
    return place(mesh_object(name, bm, MATS[mat], coll), loc, rot, scale)


def dome(name, r, loc, mat="clay", coll=None):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=r)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -1e-6], context="VERTS")
    return place(mesh_object(name, bm, MATS[mat], coll), loc)


def torus(name, R, r, loc, rot=(0, 0, 0), mat="clay", coll=None):
    bm = bmesh.new()
    segs, rings = 24, 10
    verts = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        ring = []
        for j in range(rings):
            b = 2 * math.pi * j / rings
            ring.append(bm.verts.new(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b))))
        verts.append(ring)
    for i in range(segs):
        for j in range(rings):
            bm.faces.new((verts[i][j], verts[(i + 1) % segs][j], verts[(i + 1) % segs][(j + 1) % rings], verts[i][(j + 1) % rings]))
    return place(mesh_object(name, bm, MATS[mat], coll), loc, rot)


def give_flow(obj, arrival):
    """Marks every vertex of a glowing prop part with an arrival distance and full coverage."""
    me = obj.data
    me.attributes.new("flow", "FLOAT", "POINT").data.foreach_set("value", [arrival] * len(me.vertices))
    me.attributes.new("liquid", "FLOAT", "POINT").data.foreach_set("value", [1.0] * len(me.vertices))
    uvl = me.uv_layers[0] if me.uv_layers else me.uv_layers.new(name="UVMap")
    uvl.data.foreach_set("uv", [0.5] * (2 * len(me.loops)))
    return obj


def give_flow_rising(objs, arrival, rise_m):
    """Like give_flow for parts that fill from the bottom up (the oven's fire): the arrival grows
    by `rise_m` from the lowest vertex of all the parts to the highest, so the light front climbs
    them instead of lighting them at once; `rise` (0 to 1) lets their material shade by height."""
    bpy.context.view_layer.update()            # parts placed a moment ago have no world matrix yet
    heights = [[(o.matrix_world @ v.co).z for v in o.data.vertices] for o in objs]
    lo, hi = min(map(min, heights)), max(map(max, heights))
    for o, zs in zip(objs, heights):
        give_flow(o, arrival)
        h = [(z - lo) / (hi - lo) for z in zs]
        o.data.attributes["flow"].data.foreach_set("value", [arrival + rise_m * t for t in h])
        o.data.attributes.new("rise", "FLOAT", "POINT").data.foreach_set("value", h)


# ---------------------------------------------------------------------------------------------
# The island: outline slab, remeshed, then grooves, lake basin and handmade unevenness
# ---------------------------------------------------------------------------------------------
def island(name, net, include_new):
    data = outline()
    outer = next(c for c in data["contours"] if c["kind"] == "outer")["points"]
    cu = bpy.data.curves.new(name + "_curve", "CURVE")
    cu.dimensions, cu.fill_mode = "2D", "BOTH"
    cu.extrude, cu.bevel_depth, cu.bevel_resolution = TOP / 2 - 0.004, 0.004, 4
    sp = cu.splines.new("POLY")
    sp.points.add(len(outer) - 1)
    for pt, (x, y) in zip(sp.points, outer):
        v = P(x, y)
        pt.co = (v.x, v.y, 0.0, 1.0)
    sp.use_cyclic_u = True
    tmp = link(bpy.data.objects.new(name + "_tmp", cu))
    tmp.location.z = TOP / 2
    dg = bpy.context.evaluated_depsgraph_get()
    me0 = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
    bpy.data.objects.remove(tmp)
    obj = link(bpy.data.objects.new(name, me0))
    obj.location.z = TOP / 2
    rm = obj.modifiers.new("Remesh", "REMESH")
    rm.mode, rm.voxel_size, rm.use_smooth_shade = "VOXEL", VOXEL, True
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
    obj.modifiers.clear()
    obj.data = me
    obj.location.z = 0.0
    bm = bmesh.new()
    bm.from_mesh(me)
    for v in bm.verts:
        v.co.z += TOP / 2
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.9], context="FACES")
    bm.to_mesh(me)
    bm.free()
    displace_top(me, net, include_new)
    for poly in me.polygons:
        poly.use_smooth = True
    me.materials.append(MATS["clay"])
    return obj


def channel_samples(net, include_new):
    pts, half = [], []
    for name, ch in net.items():
        if ch["state"] == "after" and not include_new:
            continue
        for x, y in ch["xy"]:
            pts.append((x, y))
            half.append(ch["half"])
        x, y = ch["xy"][-1]
        for k in range(12):                      # a round pool where every channel ends
            a = 2 * math.pi * k / 12
            pts.append((x + 0.4 * ch["half"] * math.cos(a), y + 0.4 * ch["half"] * math.sin(a)))
            half.append(ch["half"] * 1.7)
    return np.array(pts), np.array(half)


def displace_top(me, net, include_new):
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    top = co[:, 2] > TOP - 0.0045
    edge_fade = smoothstep(TOP - 0.0045, TOP - 0.0005, co[:, 2])
    xy = co[top, :2]
    samples, half = channel_samples(net, include_new)
    kd = kdtree.KDTree(len(samples))
    for i, (x, y) in enumerate(samples):
        kd.insert((x, y, 0.0), i)
    kd.balance()
    dist = np.empty(len(xy))
    hw = np.empty(len(xy))
    for i, (x, y) in enumerate(xy):
        _, idx, d = kd.find((x, y, 0.0))
        dist[i], hw[i] = d, half[idx]
    u = dist / hw
    depth = 1.15 * hw * (1 - smoothstep(0.45, 1.05, u))
    lip = 0.0007 * np.exp(-((u - 1.35) / 0.28) ** 2)
    s = signed_dist_polygon(xy, star_world())
    basin = 0.0065 * smoothstep(0.0, 0.007, s)
    star_lip = 0.0006 * np.exp(-((s + 0.004) / 0.0025) ** 2)
    calm = smoothstep(0.6, 1.3, u) * (1 - smoothstep(-0.002, 0.001, s))
    grain = np.array([noise.noise(Vector((x * 55, y * 55, 0.3))) * 0.6 + noise.noise(Vector((x * 260, y * 260, 1.7))) * 0.25 for x, y in xy])
    z = -depth + lip - basin + star_lip + 0.0009 * grain * calm
    co[top, 2] += z * edge_fade[top]
    me.vertices.foreach_set("co", co.ravel())
    me.update()


def ribbon(name, ch, mat, z_offset=0.0):
    """The water in one channel: a strip a little wider than the groove's waterline (the walls hide
    the excess), carrying `flow` per vertex and UV v across its width."""
    xy, arr, half = ch["xy"], ch["arrival"], ch["half"]
    z = TOP - LIQUID_DROP * 1.15 * half + z_offset
    w = 0.80 * half
    bm = bmesh.new()
    flow = bm.verts.layers.float.new("flow")
    cov = bm.verts.layers.float.new("liquid")
    uv = bm.loops.layers.uv.new("UVMap")
    pairs = []
    for i in range(len(xy)):
        t = xy[min(i + 1, len(xy) - 1)] - xy[max(i - 1, 0)]
        t = t / (np.linalg.norm(t) + 1e-12)
        n = np.array([-t[1], t[0]])
        l = bm.verts.new((*(xy[i] + n * w), z))
        r = bm.verts.new((*(xy[i] - n * w), z))
        for v in (l, r):
            v[flow], v[cov] = float(arr[i]) + 0.01, 1.0
        pairs.append((l, r))
    for i in range(len(pairs) - 1):
        f = bm.faces.new((pairs[i][0], pairs[i + 1][0], pairs[i + 1][1], pairs[i][1]))
        for loop, (uu, vv) in zip(f.loops, ((arr[i], 0), (arr[i + 1], 0), (arr[i + 1], 1), (arr[i], 1))):
            loop[uv].uv = (uu * 10, vv)
    end = xy[-1]
    centre = bm.verts.new((end[0], end[1], z - 0.0002))
    centre[flow], centre[cov] = float(arr[-1]) + 0.01, 1.0
    ring = []
    for k in range(20):
        a = 2 * math.pi * k / 20
        v = bm.verts.new((end[0] + 1.25 * half * math.cos(a), end[1] + 1.25 * half * math.sin(a), z - 0.0002))
        v[flow], v[cov] = float(arr[-1]) + 0.01, 1.0
        ring.append(v)
    for k in range(20):
        f = bm.faces.new((centre, ring[k], ring[(k + 1) % 20]))
        for loop in f.loops:
            loop[uv].uv = (arr[-1] * 10, 0.5 if loop.vert is centre else 0.0)
    obj = mesh_object(name, bm, mat, smooth=True)
    for layer in ("flow", "liquid"):
        src = obj.data.attributes.get(layer)
        if src is None:
            continue
    return obj


def lake():
    star = star_world()
    centre = star.mean(axis=0)
    z = TOP - 0.0045
    bm = bmesh.new()
    flow = bm.verts.layers.float.new("flow")
    cov = bm.verts.layers.float.new("liquid")
    uv = bm.loops.layers.uv.new("UVMap")
    c = bm.verts.new((centre[0], centre[1], z))
    c[flow], c[cov] = 0.01, 1.0
    ring = []
    for x, y in star[::2]:
        p = centre + (np.array([x, y]) - centre) * 1.06
        v = bm.verts.new((p[0], p[1], z))
        v[flow], v[cov] = 0.01, 1.0
        ring.append(v)
    for k in range(len(ring)):
        f = bm.faces.new((c, ring[k], ring[(k + 1) % len(ring)]))
        for loop in f.loops:
            loop[uv].uv = (0.0, 0.5 if loop.vert is c else 0.12)
    return mesh_object("Lake", bm, MATS["liquid"])


# ---------------------------------------------------------------------------------------------
# People, houses and palms (maquette scale, about 1:65)
# ---------------------------------------------------------------------------------------------
def at(n, dx=0.0, dy=0.0, dz=0.0):
    """A world point from normalised logo coordinates plus a metric offset, on the island top."""
    v = P(*n)
    return Vector((v.x + dx, v.y + dy, TOP + dz))


def figure(name, loc, facing=0.0, pose="stand", head_mat="clay_light", body_mat="clay_light", scale=1.0, coll=None, lean=0.0, wrap=None):
    """A faceless clay figure: a flared robe, shoulders, a head, two arms, and a wrap (a turban for
    "turban", a headscarf for "scarf"). `facing` is the heading in radians."""
    s = scale
    parts = []
    if pose == "sit":
        parts.append(cyl(name + "_body", 0.0049 * s, 0.0115 * s, (0, 0, 0.0128 * s), mat=body_mat, r2=0.0034 * s))
        parts.append(box(name + "_lap", (0.0085 * s, 0.009 * s, 0.003 * s), (0.004 * s, 0, 0.0085 * s), mat=body_mat))
        head_z = 0.0218 * s
    else:
        parts.append(cyl(name + "_body", 0.0062 * s, 0.0175 * s, (0, 0, 0.00875 * s), mat=body_mat, r2=0.0031 * s))
        parts.append(sphere(name + "_shoulders", 0.0042 * s, (0, 0, 0.0172 * s), scale=(0.85, 1.25, 0.55), mat=body_mat))
        head_z = 0.0222 * s
        for side in (-1, 1):
            parts.append(cyl(f"{name}_arm{side}", 0.0011 * s, 0.0102 * s, (0, side * 0.0049 * s, 0.0126 * s), rot=(side * 0.14, 0, 0), mat=body_mat))
    parts.append(sphere(name + "_head", 0.0032 * s, (0, 0, head_z), mat=head_mat))
    if wrap == "turban":
        parts.append(torus(name + "_turban", 0.0026 * s, 0.0011 * s, (0, 0, head_z + 0.0012 * s), mat="clay_light"))
    elif wrap == "scarf":
        parts.append(sphere(name + "_scarf", 0.0037 * s, (-0.0004 * s, 0, head_z + 0.0003 * s), scale=(1.0, 1.0, 1.05), mat=head_mat))
    root = bpy.data.objects.new(name, None)
    link(root, coll)
    for p in parts:
        p.parent = root
    root.location, root.rotation_euler = loc, (0, lean, facing)
    return root


def house(name, n, size=(0.03, 0.026, 0.022), rot=0.0, domed=False, door_side=-1):
    loc = at(n, dz=size[2] / 2)
    h = box(name, size, loc, rot=(0, 0, rot), wobble=0.0004)
    box(name + "_door", (0.006, 0.0012, 0.011), loc + Matrix.Rotation(rot, 3, "Z") @ Vector((0.0, door_side * size[1] / 2, -size[2] / 2 + 0.0055)), rot=(0, 0, rot), mat="opening", bevel=0.0012)
    for k in (-1, 1):
        box(f"{name}_win{k}", (0.0035, 0.0012, 0.0035), loc + Matrix.Rotation(rot, 3, "Z") @ Vector((k * size[0] * 0.3, door_side * size[1] / 2, size[2] * 0.15)), rot=(0, 0, rot), mat="opening", bevel=0.0008)
    if domed:
        dome(name + "_dome", min(size[0], size[1]) * 0.42, loc + Vector((0, 0, size[2] / 2)), mat="clay_light")
    else:
        box(name + "_parapet", (size[0] * 1.04, size[1] * 1.04, 0.0025), loc + Vector((0, 0, size[2] / 2 + 0.0008)), rot=(0, 0, rot), mat="clay_light")
    return h


def palm(name, n, height=0.05, lean=0.08, turn=0.0):
    base = at(n)
    direction = Vector((math.cos(turn) * lean, math.sin(turn) * lean, 1.0)).normalized()
    segs = 7
    for k in range(segs):
        c = base + direction * (height * (k + 0.5) / segs)
        cyl(f"{name}_t{k}", 0.0023 * (1 - 0.25 * k / segs), height / segs * 1.05, c, rot=(math.atan2(-direction.y, direction.z), math.atan2(direction.x, direction.z), 0), mat="clay_dark", segs=12, bevel=0.0004)
    crown = base + direction * height
    sphere(name + "_crown", 0.003, crown, mat="clay_dark")
    for k in range(9):
        a = 2 * math.pi * k / 9 + rng.uniform(-0.15, 0.15)
        droop = rng.uniform(0.35, 0.6)
        sphere(f"{name}_f{k}", 0.012, crown + Vector((math.cos(a) * 0.011, math.sin(a) * 0.011, -0.002)), scale=(1.0, 0.24, 0.07), rot=(0, droop, a), mat="clay_olive", segs=16)
    return crown


def jar(name, loc, mat="clay"):
    sphere(name + "_belly", 0.0042, loc, scale=(1, 1, 1.15), mat=mat)
    cyl(name + "_neck", 0.0017, 0.0035, loc + Vector((0, 0, 0.0055)), mat=mat, segs=16)
    torus(name + "_rim", 0.0019, 0.0006, loc + Vector((0, 0, 0.0074)), mat=mat)


# ---------------------------------------------------------------------------------------------
# The five lives (and the carrier), each where its channel ends
# ---------------------------------------------------------------------------------------------
def end_of(net, name):
    x, y = net[name]["xy"][-1]
    return Vector((x, y, TOP)), float(net[name]["arrival"][-1]) + 0.01


def grandmother(net):
    E, arr = end_of(net, "trunk_w")
    c = E + Vector((-0.031, 0.006, 0))
    box("G_rug", (0.064, 0.047, 0.0012), c + Vector((0, 0, 0.0006)), mat="clay_light", bevel=0.0005)
    top = c + Vector((0, 0, 0.0138))
    cyl("G_table", 0.0155, 0.0022, top, mat="clay_light", segs=40)
    cyl("G_leg", 0.0022, 0.0125, c + Vector((0, 0, 0.0063)), mat="clay_light")
    seat = c + Vector((-0.021, 0.0, 0.0085))
    box("G_seat", (0.011, 0.011, 0.002), seat, mat="clay_dark")
    box("G_back", (0.0022, 0.011, 0.013), seat + Vector((-0.0055, 0, 0.0065)), mat="clay_dark")
    figure("G_grandma", seat + Vector((0.0005, 0, -0.0085 + 0.001)), facing=0.0, pose="sit", head_mat="clay_light", body_mat="clay", wrap="scarf")
    tt = top + Vector((0, 0, 0.0011))
    base = tt + Vector((0.003, -0.0048, 0.0013))
    box("G_pillbox", (0.0215, 0.0056, 0.0026), base, mat="clay_light", bevel=0.0004)
    for k in range(7):
        lid_c = base + Vector((-0.009 + k * 0.003, 0, 0.0016))
        if k == 4:
            glow = box("G_pill_glow", (0.0024, 0.0046, 0.0005), lid_c + Vector((0, 0, -0.0001)), mat="liquid", bevel=0.0001)
            give_flow(glow, arr + 0.012)
            box("G_lid_open", (0.0026, 0.0006, 0.0048), lid_c + Vector((0, 0.0034, 0.0024)), rot=(-0.35, 0, 0), mat="clay", bevel=0.0002)
        else:
            box(f"G_lid{k}", (0.0026, 0.0052, 0.0006), lid_c, mat="clay", bevel=0.0002)
    clock = tt + Vector((0.0062, 0.0062, 0.0008))
    cyl("G_clock", 0.0056, 0.0016, clock, mat="clay_dark", segs=40)
    cyl("G_face", 0.0047, 0.0004, clock + Vector((0, 0, 0.0009)), mat="clay_light", segs=40, bevel=0.0001)
    hour = Vector((math.cos(math.radians(-150)), math.sin(math.radians(-150)), 0))
    box("G_hour", (0.0028, 0.0006, 0.0003), clock + hour * 0.0014 + Vector((0, 0, 0.0012)), rot=(0, 0, math.radians(-150)), mat="clay_dark", bevel=0.0001)
    box("G_minute", (0.0006, 0.0041, 0.0003), clock + Vector((0, 0.002, 0.00125)), mat="clay_dark", bevel=0.0001)
    cup = tt + Vector((-0.0068, 0.0045, 0.0003))
    cyl("G_saucer", 0.0045, 0.0006, cup, mat="clay_light", segs=32)
    cyl("G_cup", 0.0029, 0.0032, cup + Vector((0, 0, 0.0019)), mat="clay_light", segs=32)
    cyl("G_tea", 0.0024, 0.0003, cup + Vector((0, 0, 0.0035)), mat="clay_dark", segs=32, bevel=0.0)
    torus("G_handle", 0.0014, 0.00045, cup + Vector((0.0034, 0, 0.002)), rot=(math.pi / 2, 0, 0), mat="clay_light")
    g = tt + Vector((-0.004, -0.007, 0.0004))
    for k in (-1, 1):
        torus(f"G_lens{k}", 0.0017, 0.00032, g + Vector((k * 0.0021, 0, 0)), mat="clay_dark")
    box("G_bridge", (0.0009, 0.0004, 0.0003), g, mat="clay_dark", bevel=0.0001)


def bakery(net):
    B, arr = end_of(net, "bakery")
    oven = B + Vector((-0.024, 0.0, 0))
    cyl("B_base", 0.0185, 0.006, oven + Vector((0, 0, 0.003)), mat="clay_dark", segs=48)
    dome("B_oven", 0.0172, oven + Vector((0, 0, 0.006)), mat="clay")
    box("B_mouth", (0.003, 0.0118, 0.0062), oven + Vector((0.0152, 0, 0.0091)), mat="opening", bevel=0.001)
    cyl("B_mouth_arch", 0.0059, 0.003, oven + Vector((0.0152, 0, 0.0122)), rot=(0, math.pi / 2, 0), mat="opening", segs=32, bevel=0.001)
    fire = box("B_fire", (0.0012, 0.0092, 0.0052), oven + Vector((0.0170, 0, 0.0091)), mat="fire", bevel=0.0005)
    arch = cyl("B_fire_arch", 0.0046, 0.0012, oven + Vector((0.0170, 0, 0.0117)), rot=(0, math.pi / 2, 0), mat="fire", segs=32, bevel=0.0004)
    give_flow_rising([fire, arch], arr + 0.008, FIRE_RISE)
    house("B_shop", (-0.30, 0.19), size=(0.034, 0.026, 0.024), domed=True, door_side=-1)
    tray = B + Vector((0.004, -0.021, 0.0006))
    box("B_tray", (0.022, 0.013, 0.0012), tray, mat="clay_dark", bevel=0.0004)
    for k in range(4):
        sphere(f"B_loaf{k}", 0.0047, tray + Vector((-0.0075 + k * 0.005, 0.0, 0.0018)), scale=(0.55, 1.0, 0.42), rot=(0, 0, rng.uniform(-0.15, 0.15)), mat="clay_light")
    figure("B_baker", B + Vector((-0.004, 0.019, 0)), facing=math.radians(-120), head_mat="clay", body_mat="clay_light", wrap="turban")


def clinic(net):
    C, arr = end_of(net, "trunk_n")
    house("C_clinic", (0.025, 0.40), size=(0.05, 0.032, 0.027), door_side=-1)
    post = C + Vector((0.006, 0.010, 0))
    cyl("C_post", 0.0009, 0.022, post + Vector((0, 0, 0.011)), mat="clay_dark", segs=12)
    board = post + Vector((0, 0, 0.0255))
    box("C_board", (0.016, 0.003, 0.0105), board, mat="clay_light", bevel=0.0008)
    txt = bpy.data.curves.new("C_number_txt", "FONT")
    txt.body = "07"
    txt.font = bpy.data.fonts.load(FONT)
    txt.size, txt.extrude, txt.align_x, txt.align_y = 0.0078, 0.0004, "CENTER", "CENTER"
    tobj = link(bpy.data.objects.new("C_number_tmp", txt))
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tobj.evaluated_get(dg))
    bpy.data.objects.remove(tobj)
    num = link(bpy.data.objects.new("C_number", me))
    me.materials.append(MATS["liquid"])
    num.location = board + Vector((0, -0.0019, 0))
    num.rotation_euler = (math.pi / 2, 0, 0)
    give_flow(num, arr + 0.012)
    bench = C + Vector((-0.037, -0.004, 0))
    box("C_bench", (0.036, 0.0085, 0.0052), bench + Vector((0, 0, 0.0056)), mat="clay_dark")
    for k, dx in enumerate((-0.011, 0.0, 0.011)):
        figure(f"C_wait{k}", bench + Vector((dx, 0.001, 0.0002)), facing=math.radians(-90), pose="sit",
               head_mat="clay_light" if k != 1 else "clay", body_mat="clay" if k != 1 else "clay_light")


def field(net):
    header = net["field"]["xy"]
    xs = header[:, 0]
    for k in range(len(FIELD_ROWS) + 1):
        if k == 0:
            y = (FIELD_ROWS[0] - 0.015 - Y_CENTER) * W
        elif k == len(FIELD_ROWS):
            y = (FIELD_ROWS[-1] + 0.015 - Y_CENTER) * W
        else:
            y = ((FIELD_ROWS[k - 1] + FIELD_ROWS[k]) / 2 - Y_CENTER) * W
        x0 = float(xs[np.argmin(np.abs(header[:, 1] - y))]) - 0.008
        x_end = (left_edge(y / W + Y_CENTER) + 0.05) * W
        x = x0
        i = 0
        while x > x_end:
            sphere(f"F_crop{k}_{i}", 0.0024, (x, y + rng.uniform(-0.0005, 0.0005), TOP + 0.0011), scale=(1, 1, 0.75), mat="clay_olive", segs=14)
            x -= 0.0043
            i += 1
    hub = at((-0.155, 0.205), dz=0.013)
    torus("F_wheel", 0.0115, 0.0011, hub, rot=(math.pi / 2, 0, math.radians(35)), mat="clay_dark")
    for k in range(6):
        a = k * math.pi / 3
        box(f"F_spoke{k}", (0.0007, 0.0007, 0.022), hub, rot=(a, 0, math.radians(35)), mat="clay_dark", bevel=0.0001)
    figure("F_farmer", at((-0.20, 0.375)), facing=math.radians(-60), head_mat="clay", body_mat="clay_light", wrap="turban")


def wedding(net):
    Wd, arr = end_of(net, "wedding")
    t = Wd + Vector((0.025, -0.004, 0))
    cyl("W_cloth", 0.0196, 0.0132, t + Vector((0, 0, 0.0066)), mat="clay_light", segs=48, r2=0.0186)
    cyl("W_top", 0.0198, 0.0012, t + Vector((0, 0, 0.0136)), mat="clay_light", segs=48)
    surface = t + Vector((0, 0, 0.0142))
    for k in range(7):
        a = 2 * math.pi * k / 7
        r = 0.0 if k == 0 else 0.0026
        sphere(f"W_flower{k}", 0.0017, surface + Vector((r * math.cos(a), r * math.sin(a), 0.0016)), mat="clay_light" if k % 2 else "clay_olive", segs=14)
    for k in range(8):
        a = 2 * math.pi * k / 8 + 0.2
        d = Vector((math.cos(a), math.sin(a), 0))
        c = surface + d * 0.0145 + Vector((0, 0, 0.0018))
        for side in (-1, 1):
            card = box(f"W_card{k}_{side}", (0.0056, 0.0003, 0.0038), c + d * side * 0.0006, rot=(side * 0.32, 0, a + math.pi / 2),
                       mat="liquid" if side == 1 else "clay_light", bevel=0.0001)
            if side == 1:
                give_flow(card, arr + 0.006 + k * 0.0045)
        chair = t + d * 0.0265 + Vector((0, 0, 0.004))
        box(f"W_chair{k}", (0.0072, 0.0072, 0.008), chair, rot=(0, 0, a), mat="clay_dark", bevel=0.0012)
        if k in (0, 2, 3, 5, 6):
            figure(f"W_guest{k}", t + d * 0.027 + Vector((0, 0, 0.0005)), facing=a + math.pi, pose="sit",
                   head_mat="clay_light" if k % 2 else "clay", body_mat="clay" if k % 2 else "clay_light")


def carrier(net, state):
    K, arr = end_of(net, "new")
    spot = K + Vector((0.007, 0.009, 0))
    fig = figure("K_carrier", spot, facing=math.radians(140 if state == "before" else -20), head_mat="clay", body_mat="clay_light", wrap="turban", lean=0.12 if state == "before" else 0.0)
    if state == "before":
        yoke_c = spot + Vector((math.cos(math.radians(140)) * 0.0022, math.sin(math.radians(140)) * 0.0022, 0.0181))
        side = Vector((math.cos(math.radians(230)), math.sin(math.radians(230)), 0))
        cyl("K_yoke", 0.00065, 0.036, yoke_c, rot=(math.pi / 2, 0, math.radians(140)), mat="clay_dark", segs=12)
        for s in (-1, 1):
            end = yoke_c + side * s * 0.0165
            cyl(f"K_rope{s}", 0.00022, 0.0075, end + Vector((0, 0, -0.0038)), mat="clay_dark", segs=8, bevel=0.0)
            jar(f"K_jar{s}", end + Vector((0, 0, -0.012)), mat="clay")
    else:
        jar("K_jar_a", K + Vector((0.014, -0.004, 0.0048)), mat="clay")
        jar("K_jar_b", K + Vector((0.019, 0.004, 0.0048)), mat="clay")
    if state == "before":
        mid = net["new"]["xy"][int(len(net["new"]["xy"]) * 0.45)]
        cyl("K_tool", 0.0013, 0.03, (mid[0] + 0.004, mid[1] - 0.013, TOP + 0.0013), rot=(0, math.pi / 2, math.radians(25)), mat="clay_dark", segs=16)
        torus("K_loop", 0.0028, 0.00045, (mid[0] + 0.004 + 0.0155 * math.cos(math.radians(25)), mid[1] - 0.013 + 0.0155 * math.sin(math.radians(25)), TOP + 0.0013), rot=(0, 0, math.radians(25)), mat="clay_dark")
    return fig


_SHORE = {}


def shore():
    """The outer outline as edge arrays, loaded once."""
    if not _SHORE:
        pts = np.array([[x * W, (y - Y_CENTER) * W] for x, y in next(c for c in outline()["contours"] if c["kind"] == "outer")["points"]])
        _SHORE["a"], _SHORE["b"] = pts, np.roll(pts, -1, axis=0)
    return _SHORE["a"], _SHORE["b"]


def inside_ok(points, margin=0.012):
    """True where a point is inside the island and at least `margin` from its shore
    (all edges at once per point, so a scatter of thousands of candidates stays fast)."""
    a, b = shore()
    e = b - a
    ee = (e * e).sum(axis=1) + 1e-18
    out = []
    for p in np.atleast_2d(np.asarray(points, float)):
        d = p - a
        t = np.clip((d * e).sum(axis=1) / ee, 0, 1)
        dist = np.hypot(d[:, 0] - t * e[:, 0], d[:, 1] - t * e[:, 1]).min()
        cross = ((a[:, 1] > p[1]) != (b[:, 1] > p[1])) & (p[0] < e[:, 0] * (p[1] - a[:, 1]) / (e[:, 1] + 1e-18) + a[:, 0])
        out.append(bool(cross.sum() % 2) and dist >= margin)
    return np.array(out)


ZONES = [
    # (x range, y range) in normalised coordinates, houses, palms, people, bushes
    ((-0.47, -0.05), (0.55, 0.97), 11, 9, 5, 26),   # the big curl: the old village
    ((-0.02, 0.12), (0.58, 0.86), 1, 3, 1, 6),      # the flame: the dovecote's hill
    ((0.20, 0.49), (0.55, 0.74), 2, 5, 2, 10),      # the small curl: the wedding garden
    ((0.33, 0.48), (0.22, 0.47), 4, 4, 2, 10),      # by the lake
    ((-0.42, -0.20), (0.04, 0.24), 4, 4, 2, 10),    # the bakery quarter
    ((-0.12, 0.30), (0.02, 0.30), 5, 5, 3, 16),     # the south: medicine and the market road
    ((-0.16, 0.26), (0.30, 0.56), 5, 4, 3, 14),     # the middle: clinic and the carrier's road
    ((-0.40, -0.17), (0.20, 0.45), 0, 2, 0, 8),     # the field's edge
]


def villages(net, occupied):
    """Scatters houses, palms, people and bushes zone by zone, clear of every channel, the shore
    and each other, so the island reads as a lived-in world from any camera."""
    samples, half = channel_samples(net, True)

    def free(p, r):
        if not inside_ok([p], 0.018 + r)[0]:
            return False
        if np.min(np.linalg.norm(samples - p, axis=1) - half) < r + 0.004:
            return False
        return all(np.hypot(p[0] - q[0], p[1] - q[1]) > r + qr + 0.003 for q, qr in occupied)

    def pick(zone, r, tries=400):
        (x0, x1), (y0, y1) = zone
        for _ in range(tries):
            n = (rng.uniform(x0, x1), rng.uniform(y0, y1))
            p = np.array(P(*n).to_2d())
            if free(p, r):
                occupied.append((p, r))
                return n
        return None

    heroes = [net[k]["xy"][-1] for k in ("trunk_w", "bakery", "trunk_n", "wedding", "new")]
    count = {"house": 0, "palm": 0, "person": 0, "bush": 0}
    for z, (xr, yr, houses, palms, people, bushes) in enumerate(ZONES):
        for _ in range(houses):
            size = (rng.uniform(0.024, 0.034), rng.uniform(0.02, 0.03), rng.uniform(0.017, 0.026))
            n = pick((xr, yr), 0.5 * math.hypot(size[0], size[1]))
            if n:
                k = count["house"]
                house(f"H{k}", n, size=size, rot=rng.uniform(-0.6, 0.6), domed=rng.random() < 0.45, door_side=rng.choice((-1, 1)))
                if rng.random() < 0.35:
                    wall_len = size[0] * rng.uniform(0.9, 1.4)
                    c = at(n, dy=-size[1] * 0.9, dz=0.003)
                    box(f"H{k}_wall", (wall_len, 0.0028, 0.006), c, rot=(0, 0, rng.uniform(-0.3, 0.3)), mat="clay_light", wobble=0.0002)
                count["house"] += 1
        for _ in range(palms):
            n = pick((xr, yr), 0.012)
            if n and min(np.linalg.norm(np.array(P(*n).to_2d()) - h) for h in heroes) < 0.10:
                continue            # palms are tall: keep them out of the hero cameras' foregrounds
            if n:
                palm(f"P{count['palm']}", n, height=rng.uniform(0.04, 0.062), lean=rng.uniform(0.02, 0.15), turn=rng.uniform(0, 6.28))
                count["palm"] += 1
        for _ in range(people):
            n = pick((xr, yr), 0.006)
            if n:
                tones = rng.choice((("clay_light", "clay"), ("clay", "clay_light"), ("clay_light", "clay_dark")))
                figure(f"V{count['person']}", at(n), facing=rng.uniform(0, 6.28), head_mat=tones[0], body_mat=tones[1], scale=rng.uniform(0.92, 1.05), wrap=rng.choice(("turban", "scarf", None)))
                count["person"] += 1
        for _ in range(bushes):
            r = rng.uniform(0.0022, 0.0045)
            n = pick((xr, yr), r)
            if n:
                sphere(f"Bush{count['bush']}", r, at(n, dz=r * 0.55), scale=(1, rng.uniform(0.8, 1.2), 0.8), mat="clay_olive", segs=16)
                count["bush"] += 1
    print("VILLAGES", count)


def dovecote():
    dove = at((0.045, 0.70))
    cyl("Dovecote", 0.011, 0.034, dove + Vector((0, 0, 0.017)), mat="clay_light", r2=0.006, segs=32, wobble=0.0003)
    dome("Dovecote_top", 0.006, dove + Vector((0, 0, 0.034)), mat="clay_light")
    for j in range(12):
        a = 2 * math.pi * j / 12
        z = 0.011 + 0.007 * (j % 3)
        r = 0.011 - (0.005 * z / 0.034) + 0.0002
        box(f"Dovecote_hole{j}", (0.0022, 0.0008, 0.0022), dove + Vector((math.cos(a) * r, math.sin(a) * r, z)), rot=(0, 0, a + math.pi / 2), mat="opening", bevel=0.0004)
    return (np.array(dove.to_2d()), 0.014)


def boats():
    """Two feluccas on the star lake."""
    star = star_world()
    c = star.mean(axis=0)
    z = TOP - 0.0045
    for k, (dx, dy, heading) in enumerate(((-0.012, 0.006, 0.4), (0.014, -0.01, 2.6))):
        base = Vector((c[0] + dx, c[1] + dy, z))
        sphere(f"Boat{k}_hull", 0.0075, base + Vector((0, 0, 0.0004)), scale=(1.0, 0.32, 0.22), rot=(0, 0, heading), mat="clay_dark", segs=20)
        mast = base + Vector((0, 0, 0.007))
        cyl(f"Boat{k}_mast", 0.00035, 0.013, mast, mat="clay_dark", segs=8, bevel=0.0)
        bm = bmesh.new()
        a = bm.verts.new((0.0, 0.0, 0.0125))
        b = bm.verts.new((0.0, 0.0, 0.0012))
        cpt = bm.verts.new((0.0085, 0.0, 0.0018))
        bm.faces.new((a, b, cpt))
        sail = mesh_object(f"Boat{k}_sail", bm, MATS["clay_light"])
        sail.location, sail.rotation_euler = base, (0, 0, heading + 0.5)
        sol = sail.modifiers.new("Solid", "SOLIDIFY")
        sol.thickness = 0.0004


def props_footprint(net):
    spots = []
    for name, r in (("trunk_w", 0.065), ("bakery", 0.06), ("trunk_n", 0.06), ("wedding", 0.06), ("new", 0.04)):
        x, y = net[name]["xy"][-1]
        spots.append((np.array([x, y]), r))
    spots.append((np.array(P(-0.155, 0.205).to_2d()), 0.02))
    spots.append((star_world().mean(axis=0), 0.085))
    xs = [P(x, 0).x for x in (-0.40, -0.17)]
    for y in np.linspace(0.24, 0.36, 4):
        for x in np.linspace(xs[0], xs[1], 5):
            spots.append((np.array([x, (y - Y_CENTER) * W]), 0.016))
    return spots


def validate(net):
    bad = []
    for name, ch in net.items():
        ok = inside_ok(ch["xy"], 0.01)
        if not ok.all():
            bad.append(f"{name}: {int((~ok).sum())} samples within 1 cm of the shore")
    print("VALIDATE", bad or "all channels inside the island")


# ---------------------------------------------------------------------------------------------
# Ground, light, world
# ---------------------------------------------------------------------------------------------
def look_at(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def area(name, loc, size, energy, color, target=(0, 0, 0)):
    data = bpy.data.lights.new(name, "AREA")
    data.shape, data.size, data.energy, data.color = "SQUARE", size, energy, color
    obj = link(bpy.data.objects.new(name, data))
    obj.location = Vector(loc)
    look_at(obj, target)
    return obj


def stage():
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=2.5)
    mesh_object("Ground", bm, MATS["paper"], smooth=False)
    area("Key", (-1.15, 0.95, 0.95), 0.4, 18.0, (1.0, 0.84, 0.68))
    area("Fill", (1.1, -0.9, 0.65), 1.4, 1.0, (0.74, 0.84, 1.0))
    area("Rim", (0.55, 1.05, 0.32), 0.35, 5.0, (1.0, 0.94, 0.88))
    area("Moon", (-0.4, 0.9, 1.3), 0.4, 0.0, (0.55, 0.68, 1.0))
    world = bpy.data.worlds.new("Studio")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(HDRI)
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Rotation"].default_value = (0, 0, 0.6)
    coord = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(coord.outputs["Generated"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], env.inputs["Vector"])
    bg = nt.nodes["Background"]
    bg.inputs["Strength"].default_value = 0.12
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    cam = link(bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")))
    bpy.context.scene.camera = cam


def rig(kind):
    o = bpy.data.objects
    day = kind != "night"
    o["Key"].data.energy = 18.0 if day else 0.0
    o["Fill"].data.energy = 1.0 if day else 0.35
    o["Rim"].data.energy = 5.0 if day else 0.0
    o["Moon"].data.energy = 0.0 if day else 2.2
    bpy.context.scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.12 if day else 0.018


# ---------------------------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------------------------
def collection(name):
    c = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(c)
    return c


def build(out):
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj)
    make_materials()
    net = build_network()
    validate(net)
    before, after = collection("State_before"), collection("State_after")
    for coll, inc in ((before, False), (after, True)):
        isl = island("Island_" + coll.name.split("_")[1], net, inc)
        bpy.context.scene.collection.objects.unlink(isl)
        coll.objects.link(isl)
    for k, (name, ch) in enumerate(net.items()):
        mat = MATS["liquid_new"] if ch["state"] == "after" else MATS["liquid"]
        r = ribbon("Water_" + name, ch, mat, z_offset=-0.00002 * k)
        if ch["state"] == "after":
            bpy.context.scene.collection.objects.unlink(r)
            after.objects.link(r)
    lake()
    grandmother(net)
    bakery(net)
    clinic(net)
    field(net)
    wedding(net)
    occupied = props_footprint(net)
    occupied.append(dovecote())
    boats()
    villages(net, occupied)
    for state, coll in (("before", before), ("after", after)):
        names_before = set(bpy.data.objects.keys())
        carrier(net, state)
        for name in set(bpy.data.objects.keys()) - names_before:
            obj = bpy.data.objects[name]
            for c in obj.users_collection:
                c.objects.unlink(obj)
            coll.objects.link(obj)
    stage()
    json.dump({k: {"start": float(v["arrival"][0]), "end": float(v["arrival"][-1]), "xy_end": v["xy"][-1].tolist(), "xy_start": v["xy"][0].tolist()} for k, v in net.items()},
              open(out.replace(".blend", "_network.json"), "w"), indent=1)
    bpy.ops.wm.save_as_mainfile(filepath=out)
    print("BUILT", out, len(bpy.data.objects), "objects")


# ---------------------------------------------------------------------------------------------
# Shots and passes
# ---------------------------------------------------------------------------------------------
def network_info():
    return json.load(open(bpy.data.filepath.replace(".blend", "_network.json")))


def obj_loc(name):
    return bpy.data.objects[name].matrix_world.translation.copy()


def along(name, frac):
    ch = build_network()[name]
    x, y = ch["xy"][int((len(ch["xy"]) - 1) * frac)]
    return Vector((x, y, TOP))


def shots():
    G = obj_loc("G_table") + Vector((0, 0, 0.001))
    oven = obj_loc("B_oven") + Vector((0.016, 0, 0.0045))
    board = obj_loc("C_board")
    wt = obj_loc("W_top")
    new_mid = along("new", 0.5)
    k = build_network()["new"]["xy"]
    new_dir = math.degrees(math.atan2(k[-1][1] - k[0][1], k[-1][0] - k[0][0]))
    carrier_c = obj_loc("K_carrier_body") if "K_carrier_body" in bpy.data.objects else along("new", 1.0)
    lake_c = Vector((*star_world().mean(axis=0), TOP))
    return {
        "s01": dict(target=lake_c + Vector((-0.012, 0.004, -0.004)), az=228, el=30, dist=0.19, lens=55, fstop=5.6, state="before", rig="day", liquid=0.7),
        "s02": dict(target=P(0.03, 0.18, TOP), az=0, el=90, dist=0.27, lens=50, fstop=8, roll=18, state="before", rig="day"),
        "s03": dict(target=P(0.20, 0.31, TOP), az=135, el=38, dist=0.27, lens=65, fstop=5.6, state="before", rig="day"),
        "s04": dict(target=G + Vector((-0.006, 0, 0)), az=0, el=90, dist=0.12, lens=65, fstop=11, roll=10, state="before", rig="day"),
        "s05": dict(target=oven, az=18, el=14, dist=0.13, lens=85, fstop=4, state="before", rig="night", exposure=1.4),
        "s06": dict(target=board, az=-68, el=11, dist=0.10, lens=85, fstop=3.5, state="before", rig="day"),
        "s07": dict(target=P(-0.255, 0.30, TOP), az=0, el=90, dist=0.20, lens=50, fstop=8, roll=32, state="before", rig="day"),
        "s08": dict(target=wt, az=0, el=90, dist=0.17, lens=70, fstop=11, roll=-15, state="before", rig="day"),
        "s09": dict(target=carrier_c + Vector((math.cos(math.radians(230)) * 0.012, math.sin(math.radians(230)) * 0.012, 0.0085)), az=140, el=7, dist=0.115, lens=50, fstop=3.5, focus=0.112, fill=2.0, exposure=0.3, state="before", rig="day"),
        "s10": dict(target=new_mid, az=0, el=90, dist=0.26, lens=50, fstop=8, roll=new_dir - 180, state="after", rig="day"),
        "s11": dict(target=P(0.15, 0.30, TOP), az=120, el=30, dist=0.20, lens=45, fstop=1.8, focus=0.07, state="before", rig="day"),
        "s12": dict(target=P(-0.05, 0.25, TOP), az=300, el=26, dist=0.22, lens=45, fstop=1.8, focus=0.07, state="before", rig="day"),
        "s13a": dict(target=lake_c.lerp(Vector((0.17, 0.0, TOP)), 0.12), ortho=0.60, state="after", rig="day", res=(3600, 1507)),
        "s13b": dict(target=lake_c.lerp(Vector((0.17, 0.0, TOP)), 0.55), ortho=1.125, state="after", rig="day", res=(3600, 1507)),
        "s13c": dict(target=Vector((0.17, 0.0, TOP)), ortho=2.25, state="after", rig="day", res=(3600, 1507)),
    }


def set_camera(sc):
    cam = bpy.data.objects["Cam"]
    d = cam.data
    d.sensor_width, d.sensor_fit = 36.0, "HORIZONTAL"
    d.clip_start, d.clip_end = 0.002, 20.0
    if "ortho" in sc:
        d.type, d.ortho_scale = "ORTHO", sc["ortho"]
        d.dof.use_dof = False
        cam.location = sc["target"] + Vector((0, 0, 1.2))
        cam.rotation_euler = (0, 0, 0)
        return
    d.type, d.lens = "PERSP", sc["lens"]
    az, el = math.radians(sc["az"]), math.radians(sc["el"])
    direction = Vector((math.cos(el) * math.cos(az), math.cos(el) * math.sin(az), math.sin(el)))
    cam.location = sc["target"] + direction * sc["dist"]
    if sc["el"] > 89.5:
        cam.rotation_euler = (0, 0, math.radians(sc.get("roll", 0)))
    else:
        q = (sc["target"] - cam.location).to_track_quat("-Z", "Y")
        cam.rotation_euler = q.to_euler()
    d.dof.use_dof = True
    d.dof.focus_distance = sc.get("focus", sc["dist"])
    d.dof.aperture_fstop = sc["fstop"]
    d.dof.aperture_blades = 7


def set_state(state):
    bpy.data.collections["State_before"].hide_render = state != "before"
    bpy.data.collections["State_after"].hide_render = state != "after"


def set_lit(main, new):
    MATS_ = bpy.data.materials
    MATS_["Liquid"].node_tree.nodes["LIT"].outputs[0].default_value = main
    MATS_["LiquidNew"].node_tree.nodes["LIT"].outputs[0].default_value = new
    if "Fire" in MATS_:
        MATS_["Fire"].node_tree.nodes["LIT"].outputs[0].default_value = main


def enable_gpu():
    """Turns on every GPU Cycles can use, OptiX first on NVIDIA; False when there is none."""
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA", "HIP", "ONEAPI", "METAL"):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        if any(d.type == kind for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == kind
            return True
    return False


def render_settings(preview, flow=False, gpu=False):
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    c = s.cycles
    c.device = "GPU" if gpu and enable_gpu() else "CPU"
    c.samples = 12 if flow else (16 if preview else 64)
    c.use_adaptive_sampling = not flow
    c.adaptive_threshold = 0.05 if preview else 0.02
    c.use_denoising = not flow
    c.denoiser = "OPENIMAGEDENOISE"
    c.use_light_tree = True
    c.max_bounces = 0 if flow else 6
    c.diffuse_bounces, c.glossy_bounces, c.transmission_bounces, c.transparent_max_bounces = 2, 2, 2, 4
    c.caustics_reflective = c.caustics_refractive = False
    c.sample_clamp_indirect = 4.0
    s.render.filter_size = 1.0 if flow else 1.5
    s.render.use_persistent_data = True
    s.view_settings.view_transform = "Standard" if flow else "AgX"
    s.view_settings.look = "None"
    s.view_settings.exposure = 0.0
    img = s.render.image_settings
    if flow:
        img.file_format, img.color_mode, img.color_depth, img.exr_codec = "OPEN_EXR", "RGB", "32", "ZIP"
    else:
        img.file_format, img.color_mode, img.color_depth = "PNG", "RGB", "16"


def render(shot, passes, outdir, preview=False, gpu=False, samples=None):
    """Renders a shot's passes. `samples` overrides the sandbox's CPU budget for a final-quality
    render (the denoiser stays on); the flow and mask passes keep theirs, they are data."""
    sc = shots()[shot]
    s = bpy.context.scene
    res = sc.get("res", (1920, 804))
    if preview:
        res = (res[0] // 4, res[1] // 4)
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = res[0], res[1], 100
    set_camera(sc)
    world_bg = s.world.node_tree.nodes["Background"].inputs["Strength"]
    for p in passes:
        state = "before" if p == "before" else ("after" if p.startswith("after") else sc["state"])
        set_state(state)
        rig(sc["rig"])
        if "fill" in sc:                       # a shot facing away from the key gets its own fill
            bpy.data.objects["Fill"].data.energy = sc["fill"]
        for m in ("Liquid", "LiquidNew"):       # a wide lake close up glows less than a thin channel
            bpy.data.materials[m].node_tree.nodes["STRENGTH"].inputs[1].default_value = sc.get("liquid", 1.0)
        s.view_layers[0].material_override = None
        if p in ("lit", "after_lit", "before"):
            set_lit(1.0, 1.0)
        elif p in ("unlit",):
            set_lit(0.0, 0.0)
        elif p == "after_unlit":
            set_lit(1.0, 0.0)
        flow = p in ("flow", "mask")
        render_settings(preview, flow, gpu)
        if p == "mask":                        # the island and everything on it, exactly: white on black
            m = bpy.data.materials.get("MASK_PASS") or bpy.data.materials.new("MASK_PASS")
            m.use_nodes = True
            nt = m.node_tree
            for n in list(nt.nodes):
                if n.type != "OUTPUT_MATERIAL":
                    nt.nodes.remove(n)
            em = nt.nodes.new("ShaderNodeEmission")
            em.inputs["Strength"].default_value = 1.0
            nt.links.new(em.outputs["Emission"], nt.nodes["Material Output"].inputs["Surface"])
            s.view_layers[0].material_override = m
            bpy.data.objects["Ground"].hide_render = True
            world_bg.default_value = 0.0
            s.cycles.samples = 4
            s.render.filepath = f"{outdir}/{shot}_mask.png"
            s.render.image_settings.file_format, s.render.image_settings.color_mode, s.render.image_settings.color_depth = "PNG", "BW", "8"
            bpy.ops.render.render(write_still=True)
            bpy.data.objects["Ground"].hide_render = False
            print("RENDERED", s.render.filepath)
            continue
        if not flow:
            s.view_settings.exposure = sc.get("exposure", 0.0)
        if not preview and not flow:
            # Unlit plates only show through where the light has not arrived yet; the big
            # god's-eye plates are viewed downscaled. Both stay clean with fewer samples.
            s.cycles.samples = samples or (24 if res[0] > 3000 else (20 if p in ("unlit", "after_unlit") else 28))
            s.cycles.adaptive_threshold = 0.01 if samples else 0.04
        if flow:
            # an override material has no users, so a saved file drops it: make it when needed
            s.view_layers[0].material_override = bpy.data.materials.get("FLOW_PASS") or flow_override()
            world_bg.default_value = 0.0
        s.render.filepath = f"{outdir}/{shot}_{p}" + (".exr" if flow else ".png")
        bpy.ops.render.render(write_still=True)
        print("RENDERED", s.render.filepath)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:]
    if argv[0] == "build":
        build(argv[1])
    elif argv[0] == "render":
        samples = int(argv[argv.index("--samples") + 1]) if "--samples" in argv else None
        render(argv[1], argv[2].split(","), argv[3], preview="--preview" in argv, gpu="--gpu" in argv, samples=samples)

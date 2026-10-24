"""
The hero's picture for "Control the Eco" (ISSUES PRD-16): a glass cloche on a
machined base, a small living system inside it, and one persimmon dial.

Art direction — a precision instrument, photographed: the base is satin
ceramic with crisp chamfers and a graphite gasket where the glass sits; the
dial is knurled, set in a pocket, with a gauge of engraved ticks lit up to
where it is turned (the Controller). Inside, the system is abstract, not a toy
town: a landscape of soft contour terraces, a glowing persimmon core in a glass
shell, nodes of glass and ceramic around it, and fine threads of light carrying
beads from the core to each node (the Eco). Persimmon is the one accent.

Built from data, not from operators, so it runs the same in Blender's UI
(through Blender MCP, `execute_blender_code`) and in a background `bpy`: every
mesh is made with bmesh, every material from nodes, and nothing touches the open
file's own scenes — the build goes into a scene of its own, and running it again
replaces only its own collection.
"""

import math
import random

import bmesh
import bpy
from mathutils import Vector

SCENE_NAME = "UwU Eco Terrarium"
COLLECTION_NAME = "Terrarium"

# ── tokens (app/src/app/globals.css), sRGB ────────────────────────────────────
PEARL = "#F4F5F9"
CANVAS = "#EEF1F8"
INK = "#121115"
GRAPHITE = "#26252B"
BRAND = "#E04F26"
BRAND_LIFT = "#FF8454"
SKY = "#78A8F0"
LILAC = "#B696F0"
PEACH = "#FFAA82"
MINT = "#8CD6CE"
SAGE = "#CFE8E0"
SAGE_DEEP = "#A9D6C8"

# ── measures ──────────────────────────────────────────────────────────────────
FOOT = 0.035  # a recessed graphite foot: the base floats a hair above its shadow
BASE_RADIUS = 1.2
BASE_HEIGHT = 0.44
GASKET_HEIGHT = 0.03
DOME_RADIUS = 1.0
DOME_WALL = 0.45
FLOOR_Z = FOOT + BASE_HEIGHT + GASKET_HEIGHT
DIAL_Z = FOOT + 0.21
DIAL_SET = 55  # degrees from 3 o'clock, counter-clockwise: the dial is turned to 1 o'clock
GAUGE_FROM, GAUGE_TO = 225, -45  # the gauge's sweep, 7:30 over the top to 4:30
# contour terraces, lightest at the edge and deepening toward the core
TERRACES = ((0.95, (0.0, 0.0), "#D3E9E2"), (0.74, (-0.05, 0.05), "#B7DED2"), (0.52, (0.03, 0.07), "#98D0C0"), (0.31, (-0.01, 0.03), "#7CC2AF"))
TERRACE_HEIGHT = 0.045
CORE_RISE = 0.6  # the core floats this far above the floor, at the heart of the glass
BASE_FINISH = "graphite"  # "graphite" (satin ink, an aluminium ring under the glass) or "pearl" (satin white)


def linear(hex_colour: str, alpha: float = 1.0) -> tuple:
    """sRGB hex to the linear RGBA Blender's colour sockets expect."""
    h = hex_colour.lstrip("#")
    channels = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]

    def to_linear(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (*[to_linear(c) for c in channels], alpha)


# ── materials ─────────────────────────────────────────────────────────────────


def _input(node, *names):
    """The first socket that exists by one of its names: Blender renamed several in 4.0."""
    for name in names:
        if name in node.inputs:
            return node.inputs[name]
    return None


def _fresh(name):
    old = bpy.data.materials.get(name)
    if old is not None:
        bpy.data.materials.remove(old)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    return mat, mat.node_tree.nodes.get("Principled BSDF")


def surface(name, colour, roughness=0.45, coat=0.0, metallic=0.0, emission=None, strength=0.0, transmission=0.0):
    mat, bsdf = _fresh(name)
    bsdf.inputs["Base Color"].default_value = linear(colour)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if coat:
        sock = _input(bsdf, "Coat Weight", "Clearcoat")
        if sock is not None:
            sock.default_value = coat
    if transmission:
        _input(bsdf, "Transmission Weight", "Transmission").default_value = transmission
        bsdf.inputs["IOR"].default_value = 1.45
    if emission is not None:
        _input(bsdf, "Emission Color", "Emission").default_value = linear(emission)
        _input(bsdf, "Emission Strength").default_value = strength
    mat.diffuse_color = linear(colour)
    return mat


def glass(name, roughness=0.0):
    """Clear glass; thin-walled where Blender has the switch (5.x), and the caller solidifies it otherwise."""
    mat, bsdf = _fresh(name)
    bsdf.inputs["Base Color"].default_value = linear("#FFFFFF")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["IOR"].default_value = 1.45
    _input(bsdf, "Transmission Weight", "Transmission").default_value = 1.0
    thin = _input(bsdf, "Thin Wall")
    if thin is not None:
        thin.default_value = True
    level = _input(bsdf, "Specular IOR Level")
    if level is not None:
        level.default_value = 0.32  # less mirror than real glass: the system inside is the subject, not its reflections
    mat.diffuse_color = linear("#FFFFFF", 0.15)
    return mat, thin is not None


def halo(name, colour, strength=2.2, falloff=3.0):
    """A soft glow round the core without a compositor: emission that fades to nothing toward the sphere's rim."""
    mat, bsdf = _fresh(name)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.remove(bsdf)
    out = next(n for n in nodes if n.type == "OUTPUT_MATERIAL")
    weight = nodes.new("ShaderNodeLayerWeight")
    weight.inputs["Blend"].default_value = 0.5
    invert = nodes.new("ShaderNodeMath")
    invert.operation = "SUBTRACT"
    invert.inputs[0].default_value = 1.0
    links.new(weight.outputs["Facing"], invert.inputs[1])
    power = nodes.new("ShaderNodeMath")
    power.operation = "POWER"
    power.inputs[1].default_value = falloff
    links.new(invert.outputs[0], power.inputs[0])
    emit = nodes.new("ShaderNodeEmission")
    emit.inputs["Color"].default_value = linear(colour)
    emit.inputs["Strength"].default_value = strength
    clear = nodes.new("ShaderNodeBsdfTransparent")
    mix = nodes.new("ShaderNodeMixShader")
    links.new(power.outputs[0], mix.inputs["Fac"])
    links.new(clear.outputs[0], mix.inputs[1])
    links.new(emit.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], out.inputs["Surface"])
    mat.diffuse_color = linear(colour, 0.2)
    return mat


def materials():
    clear, thin = glass("UwU Glass")
    frost, _ = glass("UwU Frost", roughness=0.28)
    return thin, {
        "ceramic": surface("UwU Ceramic", PEARL, roughness=0.36, coat=0.15),
        "graphite": surface("UwU Graphite", GRAPHITE, roughness=0.42),
        "body": surface("UwU Body", "#1B1A20", roughness=0.34, coat=0.45) if BASE_FINISH == "graphite" else surface("UwU Body", "#E9EBF1", roughness=0.4, coat=0.2),
        "aluminium": surface("UwU Aluminium", "#D5D8E0", roughness=0.26, metallic=1.0),
        "engraving": surface("UwU Engraving", "#8D8B95" if BASE_FINISH == "graphite" else "#5A5862", roughness=0.5),
        "persimmon": surface("UwU Persimmon", BRAND, roughness=0.34, coat=0.4),
        "lit": surface("UwU Lit", BRAND, roughness=0.3, emission=BRAND, strength=0.8),
        "core": surface("UwU Core", BRAND, roughness=0.2, emission=BRAND, strength=3.0),
        "glow": halo("UwU Glow", BRAND_LIFT, strength=0.9, falloff=4.0),
        "thread": surface("UwU Thread", BRAND, roughness=0.3, emission=BRAND, strength=1.4),
        "bead": surface("UwU Bead", "#FFFFFF", roughness=0.2, emission="#FFD9C7", strength=3.0),
        "link_sky": surface("UwU Link Sky", SKY, roughness=0.3, emission=SKY, strength=1.0),
        "link_lilac": surface("UwU Link Lilac", LILAC, roughness=0.3, emission=LILAC, strength=1.0),
        "contour": surface("UwU Contour", SKY, roughness=0.3, emission=SKY, strength=0.8),
        "orbit": surface("UwU Orbit", LILAC, roughness=0.3, emission=LILAC, strength=1.8),
        "dot": surface("UwU Dot", "#FFFFFF", roughness=0.4),
        "glass": clear,
        "frost": frost,
        "sky": surface("UwU Sky", SKY, roughness=0.32, coat=0.3),
        "lilac": surface("UwU Lilac", LILAC, roughness=0.32, coat=0.3),
        "peach": surface("UwU Peach", PEACH, roughness=0.32, coat=0.3),
        "mint": surface("UwU Mint", MINT, roughness=0.32, coat=0.3),
        **{f"terrace_{i}": surface(f"UwU Terrace {i + 1}", colour, roughness=0.62) for i, (_, _, colour) in enumerate(TERRACES)},
    }


# ── geometry (bmesh, so no operator needs a context) ─────────────────────────


def link(name, bm, mat, coll, location=(0, 0, 0), rotation=(0, 0, 0), parent=None, smooth=True):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for poly in mesh.polygons:
            poly.use_smooth = True
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    coll.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    obj.location = location
    obj.rotation_euler = rotation
    return obj


def pivot(name, coll, location, rotation=(0, 0, 0)):
    """An empty that holds a part's pieces, so they move as one."""
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_size = 0.08
    empty.location = location
    empty.rotation_euler = rotation
    coll.objects.link(empty)
    return empty


def bevel(obj, width, segments=3):
    """Machined edges: a small chamfer, faces kept flat (hardened normals)."""
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.harden_normals = True
    if hasattr(obj.data, "use_auto_smooth"):  # Blender before 4.1 needs it for custom normals
        obj.data.use_auto_smooth = True
    return mod


def cylinder(radius, depth, segments=128, radius_top=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius if radius_top is None else radius_top, depth=depth)
    return bm


def sphere(radius, segments=64, rings=32):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=radius)
    return bm


def box(x, y, z):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(x, y, z), verts=bm.verts)
    return bm


def ring(major, minor, segments=128, sides=12):
    bm = bmesh.new()
    rings = []
    for i in range(segments):
        a = 2 * math.pi * i / segments
        centre = Vector((major * math.cos(a), major * math.sin(a), 0))
        out = Vector((math.cos(a), math.sin(a), 0))
        rings.append([bm.verts.new(centre + out * (minor * math.cos(b)) + Vector((0, 0, minor * math.sin(b)))) for b in (2 * math.pi * k / sides for k in range(sides))])
    for i in range(segments):
        p, q = rings[i], rings[(i + 1) % segments]
        for k in range(sides):
            bm.faces.new((p[k], p[(k + 1) % sides], q[(k + 1) % sides], q[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def cloche(radius, wall, cap_rings=40, segments=160):
    """An open-bottomed glass bell: a straight wall and a hemispherical cap, as one surface."""
    bm = bmesh.new()
    angles = [2 * math.pi * i / segments for i in range(segments)]
    rings = [[bm.verts.new((radius * math.cos(a), radius * math.sin(a), z)) for a in angles] for z in (0.0, wall * 0.5, wall)]
    for k in range(1, cap_rings):
        phi = (math.pi / 2) * k / cap_rings
        rings.append([bm.verts.new((radius * math.cos(phi) * math.cos(a), radius * math.cos(phi) * math.sin(a), wall + radius * math.sin(phi))) for a in angles])
    top = bm.verts.new((0, 0, wall + radius))
    for lower, upper in zip(rings, rings[1:]):
        for i in range(segments):
            j = (i + 1) % segments
            bm.faces.new((lower[i], lower[j], upper[j], upper[i]))
    for i in range(segments):
        bm.faces.new((rings[-1][i], rings[-1][(i + 1) % segments], top))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def thread(name, points, mat, coll, thickness):
    """A fine tube along a smooth path through the points."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = thickness
    curve.bevel_resolution = 4
    curve.resolution_u = 24
    curve.use_fill_caps = True
    spline = curve.splines.new("BEZIER")
    spline.bezier_points.add(len(points) - 1)
    for bp, p in zip(spline.bezier_points, points):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    curve.materials.append(mat)
    obj = bpy.data.objects.new(name, curve)
    coll.objects.link(obj)
    return obj


def along(p0, p1, p2, t):
    """A point on the quadratic curve that passes through p1 at t = 0.5."""
    c = p1 * 2 - (p0 + p2) * 0.5
    return p0 * (1 - t) ** 2 + c * (2 * (1 - t) * t) + p2 * (t * t)


# ── the object ────────────────────────────────────────────────────────────────


def on_face(x):
    """Where the base's curved front face is at height-independent x, and the angle that faces out of it."""
    y = -math.sqrt(BASE_RADIUS * BASE_RADIUS - x * x)
    return y, math.atan2(x, -y)


def build_base(m, coll):
    """The Controller: a satin ceramic drum, a graphite gasket, the dial in its pocket, and the gauge."""
    foot = link("Foot", cylinder(BASE_RADIUS - 0.07, FOOT), m["graphite"], coll, location=(0, 0, FOOT / 2))
    bevel(foot, 0.006, 2)
    base = link("Base", cylinder(BASE_RADIUS, BASE_HEIGHT), m["body"], coll, location=(0, 0, FOOT + BASE_HEIGHT / 2))
    bevel(base, 0.022, 4)
    gasket = link("Gasket", cylinder(DOME_RADIUS + 0.035, GASKET_HEIGHT), m["aluminium" if BASE_FINISH == "graphite" else "graphite"], coll,
                  location=(0, 0, FOOT + BASE_HEIGHT + GASKET_HEIGHT / 2))
    bevel(gasket, 0.006, 2)

    facing = (math.radians(90), 0, 0)  # a part's +Z out of the face, +Y up, +X right: a clock face
    pocket = link("Dial pocket", cylinder(0.145, 0.03, 96), m["aluminium" if BASE_FINISH == "graphite" else "graphite"], coll, location=(0, -BASE_RADIUS + 0.008, DIAL_Z), rotation=facing)
    bevel(pocket, 0.004, 2)
    knob = pivot("Dial", coll, (0, -BASE_RADIUS - 0.034, DIAL_Z), facing)
    body = link("Dial body", cylinder(0.112, 0.07, 96), m["persimmon"], coll, parent=knob)
    bevel(body, 0.01, 3)
    for i in range(40):  # knurling
        a = 2 * math.pi * i / 40
        rib = link(f"Knurl {i + 1}", box(0.012, 0.008, 0.05), m["persimmon"], coll, location=(0.112 * math.cos(a), 0.112 * math.sin(a), -0.004), rotation=(0, 0, a), parent=knob)
        bevel(rib, 0.003, 1)
    a = math.radians(DIAL_SET)
    link("Dial mark", cylinder(0.011, 0.006, 32), m["dot"], coll, location=(0.074 * math.cos(a), 0.074 * math.sin(a), 0.036), parent=knob)

    # the gauge: engraved ticks round the pocket, lit from the start of the sweep to where the dial is set
    ticks = 19
    for i in range(ticks):
        deg = GAUGE_FROM + (GAUGE_TO - GAUGE_FROM) * i / (ticks - 1)
        lit = deg >= DIAL_SET
        major = i % 3 == 0
        r = 0.196 if major else 0.19
        x, z = r * math.cos(math.radians(deg)), DIAL_Z + r * math.sin(math.radians(deg))
        y, yaw = on_face(x)
        tick = link(f"Tick {i + 1}", box(0.009, 0.006, 0.04 if major else 0.024), m["lit"] if lit else m["engraving"], coll,
                    location=(x, y - 0.001, z), rotation=(0, math.radians(90) - math.radians(deg), yaw))
        bevel(tick, 0.002, 1)


def build_cloche(m, coll, thin):
    jar = link("Cloche", cloche(DOME_RADIUS, DOME_WALL), m["glass"], coll, location=(0, 0, FLOOR_Z))
    if not thin:
        wall = jar.modifiers.new("Wall", "SOLIDIFY")
        wall.thickness = 0.012
        wall.offset = 0
    top = FLOOR_Z + DOME_WALL + DOME_RADIUS
    stem = link("Cloche stem", cylinder(0.03, 0.06, 48), m["glass"], coll, location=(0, 0, top + 0.02))
    ball = link("Cloche knob", sphere(0.065), m["glass"], coll, location=(0, 0, top + 0.105))
    for part in (jar, stem, ball):
        part.visible_shadow = False  # light passes the glass: the system inside is lit, and no caustic noise


def terrace_top(level):
    return FLOOR_Z + TERRACE_HEIGHT * (level + 1)


def build_land(m, coll):
    """Contour terraces: a landscape and a circuit at once, two of their edges traced in light."""
    for i, (radius, (cx, cy), _) in enumerate(TERRACES):
        t = link(f"Terrace {i + 1}", cylinder(radius, TERRACE_HEIGHT, 160), m[f"terrace_{i}"], coll,
                 location=(cx, cy, FLOOR_Z + TERRACE_HEIGHT * (i + 0.5)))
        bevel(t, 0.016, 4)
        if i in (1, 2):
            link(f"Contour {i + 1}", ring(radius - 0.012, 0.0022, 192, 6), m["contour"], coll, location=(cx, cy, terrace_top(i) + 0.001))


def build_core(m, coll):
    """The control plane: a persimmon heart floating in a glass shell at the centre of the glass, its glow, one orbit."""
    cx, cy = TERRACES[-1][1]
    z = FLOOR_Z + CORE_RISE
    link("Core", sphere(0.075), m["core"], coll, location=(cx, cy, z))
    shell = link("Core shell", sphere(0.14), m["glass"], coll, location=(cx, cy, z))
    glow = link("Core glow", sphere(0.22, 48, 24), m["glow"], coll, location=(cx, cy, z))
    orbit = link("Core orbit", ring(0.23, 0.0045, 192, 8), m["orbit"], coll, location=(cx, cy, z))
    orbit.rotation_euler = (math.radians(74), 0, math.radians(24))
    for part in (shell, glow, orbit):
        part.visible_shadow = False
    # the beam that grounds it: a hair of light down to the highest terrace
    top = terrace_top(len(TERRACES) - 1)
    thread("Core beam", [Vector((cx, cy, top)), Vector((cx, cy, (top + z) / 2)), Vector((cx, cy, z - 0.14))], m["thread"], coll, thickness=0.0025)
    return Vector((cx, cy, z))


NODES = (
    # angle°, radius, terrace level (None floats), height above it, size, material, shape
    (210, 0.72, 0, 0.0, 0.1, "frost", "sphere"),
    (258, 0.6, 1, 0.0, 0.078, "sky", "sphere"),
    (318, 0.62, 1, 0.0, 0.085, "peach", "cube"),
    (22, 0.74, 0, 0.0, 0.095, "mint", "sphere"),
    (80, 0.5, 2, 0.0, 0.075, "lilac", "cube"),
    (130, 0.66, 1, 0.0, 0.11, "frost", "sphere"),
    (165, 0.44, None, 0.98, 0.06, "ceramic", "cube"),
    (345, 0.42, None, 0.9, 0.07, "sky", "sphere"),
    (60, 0.38, None, 1.06, 0.055, "peach", "sphere"),
)


def build_nodes(m, coll, core):
    """The services the system wires together — on the terraces, or floating like satellites — each tied to the core by a thread of light."""
    places = []
    for i, (deg, r, level, rise, size, mat, shape) in enumerate(NODES):
        a = math.radians(deg)
        x, y = r * math.cos(a), r * math.sin(a)
        if level is None:
            centre = Vector((x, y, FLOOR_Z + rise))
        else:
            z = terrace_top(level)
            pad = link(f"Node {i + 1} pad", cylinder(size * 0.95, 0.012, 64), m["graphite"], coll, location=(x, y, z + 0.006))
            bevel(pad, 0.003, 1)
            centre = Vector((x, y, z + 0.012 + size))
        if shape == "sphere":
            body = link(f"Node {i + 1}", sphere(size), m[mat], coll, location=centre)
        else:
            body = link(f"Node {i + 1}", box(size * 1.5, size * 1.5, size * 1.5), m[mat], coll, location=centre - Vector((0, 0, size * 0.25)), rotation=(0, 0, a))
            bevel(body, size * 0.3, 4)
        if mat == "frost":
            body.visible_shadow = False
        places.append(centre)
        sag = -0.1 if level is None else 0.12 + 0.05 * (i % 3)
        mid = (core + centre) * 0.5 + Vector((0, 0, sag))
        thread(f"Thread {i + 1}", [core, mid, centre], m["thread"], coll, thickness=0.0055)
        for t in (0.32, 0.7):
            link(f"Bead {i + 1}.{int(t * 100)}", sphere(0.016, 24, 12), m["bead"], coll, location=along(core, mid, centre, t))
    # a few node-to-node links: the system talks to itself too
    for i, (a, b, mat) in enumerate(((0, 1, "link_sky"), (2, 3, "link_lilac"), (4, 5, "link_sky"), (5, 0, "link_lilac"), (6, 7, "link_sky"))):
        p, q = places[a], places[b]
        mid = (p + q) * 0.5 + Vector((0, 0, 0.1))
        thread(f"Link {i + 1}", [p, mid, q], m[mat], coll, thickness=0.0036)


def build_air(m, coll):
    """A few motes of light in the glass: the system is alive, not a model."""
    rnd = random.Random(9)
    for i in range(26):
        a = rnd.uniform(0, 2 * math.pi)
        r = rnd.uniform(0.15, 0.82)
        z = FLOOR_Z + rnd.uniform(0.35, 1.05)
        link(f"Mote {i + 1}", sphere(rnd.uniform(0.004, 0.0075), 12, 6), m["bead"], coll, location=(r * math.cos(a), r * math.sin(a), z))


def build(new_scene: bool = True):
    scene = bpy.data.scenes.get(SCENE_NAME) or bpy.data.scenes.new(SCENE_NAME) if new_scene else bpy.context.scene
    old = bpy.data.collections.get(COLLECTION_NAME)
    if old is not None:
        for obj in list(old.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.collections.remove(old)
    coll = bpy.data.collections.new(COLLECTION_NAME)
    scene.collection.children.link(coll)
    thin, m = materials()
    build_base(m, coll)
    build_cloche(m, coll, thin)
    build_land(m, coll)
    core = build_core(m, coll)
    build_nodes(m, coll, core)
    build_air(m, coll)
    stage(scene, coll)
    return scene


def stage(scene, coll):
    """A product photograph: soft key, two strips that draw the glass, a rim, the page's sky through the glass."""
    world = bpy.data.worlds.get("UwU Studio") or bpy.data.worlds.new("UwU Studio")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    # a dim studio: the glass is drawn by its dark edges and the strips' highlights, as on a photographer's table
    bg.inputs["Color"].default_value = linear("#2B2D35")
    bg.inputs["Strength"].default_value = 0.45
    scene.world = world

    def light(name, location, energy, size, colour, shape="SQUARE", size_y=None, aim=(0, 0, 0.9)):
        data = bpy.data.lights.new(name, "AREA")
        data.energy = energy
        data.shape = shape
        data.size = size
        if size_y is not None:
            data.size_y = size_y
        data.color = linear(colour)[:3]
        obj = bpy.data.objects.new(name, data)
        obj.location = location
        obj.rotation_euler = (Vector(aim) - Vector(location)).to_track_quat("-Z", "Y").to_euler()
        coll.objects.link(obj)

    light("Key", (-3.6, -3.8, 5.2), 760, 5.0, "#FFF6EE")
    light("Strip left", (-3.0, -1.6, 1.7), 260, 0.3, "#FFFFFF", shape="RECTANGLE", size_y=3.2)
    light("Strip right", (3.1, -1.3, 1.9), 200, 0.3, "#F3F0FF", shape="RECTANGLE", size_y=3.2)
    light("Rim", (0.6, 4.2, 3.9), 520, 3.0, "#E8E2FF")
    light("Fill", (0.0, -5.2, 0.7), 70, 4.0, "#EEF4FF", aim=(0, 0, 0.4))
    light("Kicker", (3.4, 2.2, 0.9), 170, 1.2, "#FFFFFF", shape="RECTANGLE", size_y=2.4, aim=(0, 0, 0.3))
    light("Top", (0.0, 0.0, 4.6), 160, 1.6, "#FFFFFF", aim=(0, 0, 0))

    floor = link("Shadow catcher", box(12, 12, 0.001), surface("UwU Floor", CANVAS), coll, location=(0, 0, -0.0005), smooth=False)
    floor.is_shadow_catcher = True

    focus = bpy.data.objects.new("Focus", None)
    focus.location = (0, 0, 0.78)
    coll.objects.link(focus)
    cam_data = bpy.data.cameras.new("Camera")
    cam_data.lens = 80
    cam_data.dof.use_dof = True
    cam_data.dof.focus_object = focus
    cam_data.dof.aperture_fstop = 2.2
    cam = bpy.data.objects.new("Camera", cam_data)
    cam.location = (0.0, -6.95, 2.86)
    aim = bpy.data.objects.new("Camera target", None)
    aim.location = (0, 0, 0.84)
    coll.objects.link(aim)
    track = cam.constraints.new("TRACK_TO")
    track.target = aim
    track.track_axis = "TRACK_NEGATIVE_Z"
    track.up_axis = "UP_Y"
    coll.objects.link(cam)
    scene.camera = cam

    scene.render.engine = "CYCLES"
    scene.cycles.samples = 384
    scene.cycles.use_denoising = True
    scene.cycles.caustics_refractive = False
    scene.cycles.caustics_reflective = False
    scene.render.film_transparent = True
    scene.cycles.film_transparent_glass = True  # the page's own sky shows through the glass
    scene.render.resolution_x = 1120
    scene.render.resolution_y = 1120
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"  # the tokens' colours as written: persimmon stays persimmon


if __name__ == "__main__":
    build(new_scene=True)

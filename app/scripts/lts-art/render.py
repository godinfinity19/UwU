"""Long to Shorts: the page's three pictures, built from code in Blender and rendered per platform (ADR-116).

Each piece is a scene of its own (`UWU-LTS-<piece>`), so the file open in Blender is never touched, and each
platform is a grade of the same scene: its colours on the screens, in the two rim lights and on the progress bar.
Run it in the owner's open Blender over the BlenderMCP socket, one picture per call (seconds on the GPU, so no
long job holds the window, ISSUES ME-39):

    import runpy; runpy.run_path(r'<this file>')['run']('hero', 'youtube', r'<out.png>')

or headless: `blender -b --factory-startup -P render.py -- <piece> <platform> <out.png> [preview]`.

pieces: hero (a vertical short in front of the long video it came from, two clips on the way between them),
stack (three clips fanned, the platform's plate on the front one), screen (the long video with its cuts marked).

The platform logo is never rendered (W-38: a lit, turned or extruded copy of a logo is a redrawn one): the picture
holds a plate that faces the camera, and the page lays the official file on it at the place `anchor()` measures.
Colours are measured from the platforms' own files (ME-56) and match `lib/platforms/brand.ts`; a tint is the
official colour mixed with white, named as such. The view transform is Standard so a screen's colour is the hex.
"""
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

PLATFORMS = {
    # YouTube's red (its icon) and the pink its player's progress bar ends on (#FF0033 80%, #FF2791)
    'youtube': {'dark': False, 'screen': ('#FF0033', '#FF0033', '#FF0033', '#FF2791'), 'rim': ('#FF0033', '#FF2791'),
                'bar': ('#FF0033', '#FF2791')},
    # the Instagram glyph's own gradient, measured along its diagonal
    'instagram': {'dark': False, 'screen': ('#F7CC45', '#ED6C43', '#EA3595', '#DC2FBC'), 'rim': ('#ED6C43', '#DC2FBC'),
                  'bar': ('#ED6C43', '#DC2FBC')},
    # Facebook blue, and a tint of it (25% white)
    'facebook': {'dark': False, 'screen': ('#0866FF', '#0866FF', '#468CFF', '#468CFF'), 'rim': ('#0866FF', '#468CFF'),
                 'bar': ('#0866FF', '#0866FF')},
    # TikTok's black with its cyan and its red
    'tiktok': {'dark': True, 'screen': ('#25F4EE', '#000000', '#000000', '#FE2C55'), 'rim': ('#25F4EE', '#FE2C55'),
               'bar': ('#25F4EE', '#FE2C55')},
    # X is black and white; the grey is a tint of black (18% white)
    'x': {'dark': True, 'screen': ('#000000', '#2E2E2E', '#2E2E2E', '#000000'), 'rim': ('#FFFFFF', '#BFBFBF'),
          'bar': ('#FFFFFF', '#FFFFFF')},
    # Snap Yellow (its guidelines, p.11) and a tint of it (35% white)
    'snapchat': {'dark': False, 'screen': ('#FFFC00', '#FFFC00', '#FFFD59', '#FFFD59'), 'rim': ('#FFFC00', '#FFFD59'),
                 'bar': ('#FFFC00', '#FFFC00')},
}

SIZES = {'hero': (1280, 960), 'stack': (960, 960), 'screen': (1280, 960)}
PREFIX = 'UWU-LTS-'


# ── colour ──────────────────────────────────────────────────────────────────────────────────────────────────────

def linear(hex_value):
    """sRGB hex to the scene-linear values Blender's colour sockets take."""
    value = hex_value.lstrip('#')
    channels = []
    for i in (0, 2, 4):
        c = int(value[i:i + 2], 16) / 255
        channels.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(channels)


def rgba(hex_value, scale=1.0):
    r, g, b = linear(hex_value)
    return (r * scale, g * scale, b * scale, 1.0)


def mute(hex_value, amount, toward='#1B1B22'):
    """A colour moved toward a dark neutral: the long video behind the short wears its platform quietly."""
    a = [int(hex_value.lstrip('#')[i:i + 2], 16) for i in (0, 2, 4)]
    b = [int(toward.lstrip('#')[i:i + 2], 16) for i in (0, 2, 4)]
    return '#' + ''.join(f'{round(x + (y - x) * amount):02X}' for x, y in zip(a, b))


def luminance(hex_value):
    """A colour's relative luminance, as WCAG measures it."""
    r, g, b = linear(hex_value)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(one, other):
    """How far two colours stand apart: 1 for the same colour, 21 for black on white."""
    high, low = sorted((luminance(one), luminance(other)), reverse=True)
    return (high + 0.05) / (low + 0.05)


SPEAKER_CONTRAST = 2.6
"""How far a speaker stands from a dark picture behind them. A light platform's darker shade stands 2.0 to 3.0 from
its picture; a fixed step toward grey left TikTok's and X's at 1.1, a figure nobody could see (ISSUES ME-142)."""


def speaker_tone(ground, dark):
    """The speaker as a shade of the picture behind them: darker on a light platform, and on a dark one lighter by
    as much as it takes to be seen, never by a fixed step (black moved halfway to grey is still black)."""
    if not dark:
        return mute(ground, 0.42, '#0B0B0E')
    for step in range(1, 101):
        tone = mute(ground, step / 100, '#E6E6EC')
        if contrast(tone, ground) >= SPEAKER_CONTRAST:
            return tone
    return '#E6E6EC'


# ── nodes ───────────────────────────────────────────────────────────────────────────────────────────────────────

def socket(sockets, key):
    """A node socket by its identifier, then its name (the Mix node repeats names across its types)."""
    for s in sockets:
        if s.identifier == key:
            return s
    for s in sockets:
        if s.name == key:
            return s
    raise KeyError(key)


def fresh_material(name):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.node_tree.nodes.clear()
    return mat


def surface(name, color, roughness, metallic=0.0, coat=0.0, coat_roughness=0.05):
    mat = fresh_material(name)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    out = nodes.new('ShaderNodeOutputMaterial')
    bsdf = nodes.new('ShaderNodeBsdfPrincipled')
    socket(bsdf.inputs, 'Base Color').default_value = color
    socket(bsdf.inputs, 'Roughness').default_value = roughness
    socket(bsdf.inputs, 'Metallic').default_value = metallic
    socket(bsdf.inputs, 'Coat Weight').default_value = coat
    socket(bsdf.inputs, 'Coat Roughness').default_value = coat_roughness
    links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return mat


def restyle(name, color, roughness, metallic, coat):
    bsdf = next(n for n in bpy.data.materials[name].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    socket(bsdf.inputs, 'Base Color').default_value = color
    socket(bsdf.inputs, 'Roughness').default_value = roughness
    socket(bsdf.inputs, 'Metallic').default_value = metallic
    socket(bsdf.inputs, 'Coat Weight').default_value = coat


def glow(name, color, strength=1.0):
    mat = fresh_material(name)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    out = nodes.new('ShaderNodeOutputMaterial')
    emit = nodes.new('ShaderNodeEmission')
    emit.inputs['Color'].default_value = color
    emit.inputs['Strength'].default_value = strength
    links.new(emit.outputs['Emission'], out.inputs['Surface'])
    return mat


def set_ramp(ramp, stops, dim=1.0, positions=None):
    """Lay colour stops on a ColorRamp, evenly unless positions are given."""
    elements = ramp.color_ramp.elements
    while len(elements) > 1:
        elements.remove(elements[-1])
    positions = positions or [i / (len(stops) - 1) for i in range(len(stops))]
    elements[0].position = positions[0]
    elements[0].color = rgba(stops[0], dim)
    for position, hex_value in zip(positions[1:], stops[1:]):
        element = elements.new(position)
        element.color = rgba(hex_value, dim)


def ramp_glow(name, strength=1.0):
    """An emission whose colour runs along the panel's width (a progress bar)."""
    mat = fresh_material(name)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    out = nodes.new('ShaderNodeOutputMaterial')
    emit = nodes.new('ShaderNodeEmission')
    emit.inputs['Strength'].default_value = strength
    coords = nodes.new('ShaderNodeTexCoord')
    split = nodes.new('ShaderNodeSeparateXYZ')
    ramp = nodes.new('ShaderNodeValToRGB')
    ramp.name = 'grade'
    links.new(coords.outputs['UV'], split.inputs['Vector'])
    links.new(split.outputs['X'], ramp.inputs['Fac'])
    links.new(ramp.outputs['Color'], emit.inputs['Color'])
    links.new(emit.outputs['Emission'], out.inputs['Surface'])
    return mat


def screen(name, stops, dim=1.0, coat=1.0, roughness=0.2, specular=0.5):
    """A lit screen behind glass: the platform's colours from bottom-left to top-right (the way the brands' own
    gradients run), a few soft lights in the frame so it reads as a picture, and a darker lower third, as a real
    frame is under its captions. The glass is a clear coat over the emission; a screen seen at a slant takes a
    rougher, duller surface, or the fill light lies on it as a band."""
    mat = fresh_material(name)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    out = nodes.new('ShaderNodeOutputMaterial')
    bsdf = nodes.new('ShaderNodeBsdfPrincipled')
    socket(bsdf.inputs, 'Base Color').default_value = (0, 0, 0, 1)
    socket(bsdf.inputs, 'Roughness').default_value = roughness
    socket(bsdf.inputs, 'Specular IOR Level').default_value = specular
    socket(bsdf.inputs, 'Coat Weight').default_value = coat
    socket(bsdf.inputs, 'Coat Roughness').default_value = 0.025
    socket(bsdf.inputs, 'Emission Strength').default_value = 1.0
    coords = nodes.new('ShaderNodeTexCoord')
    split = nodes.new('ShaderNodeSeparateXYZ')
    links.new(coords.outputs['UV'], split.inputs['Vector'])
    diagonal = nodes.new('ShaderNodeMath')
    diagonal.operation = 'ADD'
    links.new(split.outputs['X'], diagonal.inputs[0])
    links.new(split.outputs['Y'], diagonal.inputs[1])
    half = nodes.new('ShaderNodeMath')
    half.operation = 'MULTIPLY'
    half.inputs[1].default_value = 0.5
    links.new(diagonal.outputs[0], half.inputs[0])
    ramp = nodes.new('ShaderNodeValToRGB')
    ramp.name = 'grade'
    set_ramp(ramp, stops, dim)
    links.new(half.outputs[0], ramp.inputs['Fac'])
    spots = nodes.new('ShaderNodeTexVoronoi')
    spots.inputs['Scale'].default_value = 2.4
    links.new(coords.outputs['UV'], spots.inputs['Vector'])
    soft = nodes.new('ShaderNodeMapRange')
    soft.name = 'spots'
    soft.inputs['From Min'].default_value = 0.0
    soft.inputs['From Max'].default_value = 0.4
    soft.inputs['To Min'].default_value = 0.12
    soft.inputs['To Max'].default_value = 0.0
    links.new(spots.outputs['Distance'], soft.inputs['Value'])
    lift = nodes.new('ShaderNodeMix')
    lift.data_type = 'RGBA'
    lift.blend_type = 'SCREEN'
    links.new(soft.outputs['Result'], socket(lift.inputs, 'Factor_Float'))
    links.new(ramp.outputs['Color'], socket(lift.inputs, 'A_Color'))
    socket(lift.inputs, 'B_Color').default_value = (1, 1, 1, 1)
    shade = nodes.new('ShaderNodeMapRange')
    shade.inputs['From Min'].default_value = 0.0
    shade.inputs['From Max'].default_value = 0.42
    shade.inputs['To Min'].default_value = 0.4
    shade.inputs['To Max'].default_value = 1.0
    links.new(split.outputs['Y'], shade.inputs['Value'])
    tone = nodes.new('ShaderNodeCombineColor')
    for channel in ('Red', 'Green', 'Blue'):
        links.new(shade.outputs['Result'], tone.inputs[channel])
    darken = nodes.new('ShaderNodeMix')
    darken.data_type = 'RGBA'
    darken.blend_type = 'MULTIPLY'
    socket(darken.inputs, 'Factor_Float').default_value = 1.0
    links.new(socket(lift.outputs, 'Result_Color'), socket(darken.inputs, 'A_Color'))
    links.new(tone.outputs['Color'], socket(darken.inputs, 'B_Color'))
    links.new(socket(darken.outputs, 'Result_Color'), socket(bsdf.inputs, 'Emission Color'))
    links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return mat


# ── geometry ────────────────────────────────────────────────────────────────────────────────────────────────────

def rounded_outline(width, height, radius, segments=10):
    """A rounded rectangle's outline, counter-clockwise from its top-right corner."""
    radius = min(radius, width / 2 * 0.999, height / 2 * 0.999)
    corners = ((width / 2 - radius, height / 2 - radius, 0), (-width / 2 + radius, height / 2 - radius, 90),
               (-width / 2 + radius, -height / 2 + radius, 180), (width / 2 - radius, -height / 2 + radius, 270))
    points = []
    for cx, cy, start in corners:
        for step in range(segments + 1):
            angle = math.radians(start + 90 * step / segments)
            points.append((cx + radius * math.cos(angle), cy + radius * math.sin(angle)))
    return points


def link(scene, obj):
    scene.collection.objects.link(obj)
    return obj


def slab(scene, name, width, height, depth, radius, bevel, materials, segments=12):
    """A rounded slab in its own XY, its face toward +Z: the face takes the first material, the sides the second."""
    bm = bmesh.new()
    points = rounded_outline(width, height, radius, segments)
    bottom = [bm.verts.new((x, y, -depth / 2)) for x, y in points]
    top = [bm.verts.new((x, y, depth / 2)) for x, y in points]
    bm.faces.new(list(reversed(bottom)))
    bm.faces.new(top)
    count = len(points)
    for i in range(count):
        j = (i + 1) % count
        bm.faces.new((bottom[i], bottom[j], top[j], top[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for face in bm.faces:
        face.material_index = 0 if abs(face.normal.z) > 0.5 else 1
        face.smooth = True
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for material in materials:
        mesh.materials.append(material)
    obj = link(scene, bpy.data.objects.new(name, mesh))
    if bevel > 0:
        mod = obj.modifiers.new('round', 'BEVEL')
        mod.width = bevel
        mod.segments = 6
        mod.limit_method = 'ANGLE'
        mod.angle_limit = math.radians(50)
        mod.harden_normals = True
    return obj


def panel(scene, name, width, height, radius, material, parent=None, z=0.0, x=0.0, y=0.0):
    """A flat rounded rectangle with UVs across it, laid on its parent's face."""
    bm = bmesh.new()
    face = bm.faces.new([bm.verts.new((px, py, 0)) for px, py in rounded_outline(width, height, radius, 8)])
    uv = bm.loops.layers.uv.new('UVMap')
    for loop in face.loops:
        loop[uv].uv = (loop.vert.co.x / width + 0.5, loop.vert.co.y / height + 0.5)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(material)
    obj = link(scene, bpy.data.objects.new(name, mesh))
    obj.parent = parent
    obj.location = (x, y, z)
    return obj


def top_rounded_outline(width, height, radius, segments=10):
    """A rectangle whose top corners are rounded and bottom corners square, counter-clockwise."""
    radius = min(radius, width / 2 * 0.999, height * 0.999)
    points = [(width / 2, -height / 2)]
    for cx, start in ((width / 2 - radius, 0), (-width / 2 + radius, 90)):
        for step in range(segments + 1):
            angle = math.radians(start + 90 * step / segments)
            points.append((cx + radius * math.cos(angle), height / 2 - radius + radius * math.sin(angle)))
    points.append((-width / 2, -height / 2))
    return points


def shape(scene, name, points, material, parent, z, x=0.0, y=0.0):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(px, py, 0) for px, py in points], [], [tuple(range(len(points)))])
    mesh.materials.append(material)
    obj = link(scene, bpy.data.objects.new(name, mesh))
    obj.parent = parent
    obj.location = (x, y, z)
    return obj


def speaker(scene, name, width, height, material, parent, scale=1.0, x=0.0):
    """Someone talking to the camera, head and shoulders, standing on the frame's bottom edge: the long video
    and the short cut from it show the same person."""
    shoulders_w, shoulders_h = width * 0.7 * scale, height * 0.26 * scale
    shape(scene, f'{name}-shoulders', top_rounded_outline(shoulders_w, shoulders_h, shoulders_w * 0.34), material, parent,
          0.0006, x, -height / 2 + shoulders_h / 2)
    head = width * 0.3 * scale
    panel(scene, f'{name}-head', head, head * 1.12, head / 2, material, parent, 0.0006, x,
          -height / 2 + shoulders_h + head * 0.5)


def toward_camera(point, cam, distance):
    """A point moved toward the camera: what floats there stays over the same place in the picture."""
    return point + (cam.location - point).normalized() * distance


def triangle(scene, name, size, material, parent, z, x=0.0):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(-size * 0.42, -size * 0.5, 0), (size * 0.58, 0, 0), (-size * 0.42, size * 0.5, 0)], [], [(0, 1, 2)])
    mesh.materials.append(material)
    obj = link(scene, bpy.data.objects.new(name, mesh))
    obj.parent = parent
    obj.location = (x, 0, z)
    return obj


def aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()


def camera(scene, piece, location, target, lens):
    data = bpy.data.cameras.new(f'{piece}:CAM')
    data.lens = lens
    data.sensor_width = 36
    obj = link(scene, bpy.data.objects.new(f'{piece}:CAM', data))
    obj.location = location
    aim(obj, target)
    scene.camera = obj
    return obj


def area(scene, name, location, target, size, size_y, energy, color=(1.0, 1.0, 1.0)):
    """A soft area light that casts no shadow: the pictures carry none (`lights`)."""
    data = bpy.data.lights.new(name, 'AREA')
    data.shape = 'RECTANGLE'
    data.size, data.size_y = size, size_y
    data.energy = energy
    data.color = color
    data.use_shadow = False
    obj = link(scene, bpy.data.objects.new(name, data))
    obj.location = location
    aim(obj, target)
    obj.visible_camera = False
    return obj


def stand(obj, location, lean, yaw, roll=0.0):
    """Stand a slab up (its face toward -Y), leaning its top back by `lean` and turning it by `yaw` (degrees)."""
    obj.location = location
    obj.rotation_euler = (math.radians(90 - lean), math.radians(roll), math.radians(yaw))


# ── pieces ──────────────────────────────────────────────────────────────────────────────────────────────────────

def palette(piece):
    return {
        'body': surface(f'{piece}:MAT-body', (0.86, 0.865, 0.88, 1), 0.36, coat=0.55),
        'edge': surface(f'{piece}:MAT-edge', (0.9, 0.91, 0.92, 1), 0.24, metallic=1.0),
        'plate': surface(f'{piece}:MAT-plate', (0.93, 0.935, 0.945, 1), 0.32, coat=0.7),
        'glass': surface(f'{piece}:MAT-glass', (0.004, 0.004, 0.005, 1), 0.06, coat=1.0, coat_roughness=0.02),
        'screen': screen(f'{piece}:MAT-screen', PLATFORMS['youtube']['screen'], coat=0.6),
        'screen_back': screen(f'{piece}:MAT-screen-back', PLATFORMS['youtube']['screen'], coat=0.04, roughness=0.55,
                              specular=0.15),
        'screen_card': screen(f'{piece}:MAT-screen-card', PLATFORMS['youtube']['screen'], coat=0.5),
        'speaker': glow(f'{piece}:MAT-speaker', (0.1, 0.0, 0.01, 1), 1.0),
        'speaker_back': glow(f'{piece}:MAT-speaker-back', (0.05, 0.0, 0.01, 1), 1.0),
        'white': glow(f'{piece}:MAT-ui-white', (1, 1, 1, 1), 1.0),
        'soft': glow(f'{piece}:MAT-ui-soft', (1, 1, 1, 1), 0.5),
        'ink': glow(f'{piece}:MAT-ui-ink', (0.01, 0.01, 0.014, 1), 1.0),
        'bar': ramp_glow(f'{piece}:MAT-ui-bar'),
    }


def short_ui(scene, piece, face, width, height, m):
    """What a vertical short shows over its picture: two caption lines, the progress bar, the action column."""
    left = -width / 2 + 0.034
    for i, (w, y) in enumerate(((0.235, -height / 2 + 0.205), (0.165, -height / 2 + 0.17))):
        panel(scene, f'{piece}:UI-caption-{i}', w, 0.021, 0.0104, m['white'], face, 0.0012, left + w / 2, y)
    track = width - 0.068
    bar_y = -height / 2 + 0.062
    panel(scene, f'{piece}:UI-track', track, 0.0075, 0.0037, m['soft'], face, 0.0012, 0, bar_y)
    fill = track * 0.56
    panel(scene, f'{piece}:UI-fill', fill, 0.0085, 0.0042, m['bar'], face, 0.0022, -track / 2 + fill / 2, bar_y)
    panel(scene, f'{piece}:UI-head', 0.02, 0.02, 0.0099, m['white'], face, 0.0032, -track / 2 + fill, bar_y)
    for i, y in enumerate((-0.03, 0.045, 0.12)):
        panel(scene, f'{piece}:UI-action-{i}', 0.046, 0.046, 0.0229, m['soft'], face, 0.0012, width / 2 - 0.047, y)


def timeline(scene, piece, face, width, height, m, cuts=((0.38, 0.58),)):
    """The long video's timeline: a track, its minute ticks and the stretch that became a short."""
    track = width - 0.09
    y = -height / 2 + 0.05
    panel(scene, f'{piece}:UI-wide-track', track, 0.009, 0.0045, m['soft'], face, 0.0012, 0, y)
    for i in range(1, 8):
        panel(scene, f'{piece}:UI-wide-tick-{i}', 0.004, 0.024, 0.0019, m['soft'], face, 0.0012, -track / 2 + track * i / 8, y)
    for i, (start, end) in enumerate(cuts):
        w = track * (end - start)
        panel(scene, f'{piece}:UI-wide-cut-{i}', w, 0.014, 0.007, m['bar'], face, 0.0022, -track / 2 + track * start + w / 2, y)


def clip_card(scene, piece, name, width, height, m, screen_material):
    body = slab(scene, name, width, height, 0.014, 0.026, 0.004, [m['body'], m['edge']], 10)
    inner_w, inner_h = width - 0.016, height - 0.016
    face = panel(scene, f'{name}-screen', inner_w, inner_h, 0.02, screen_material, body, 0.0072)
    panel(scene, f'{name}-caption', inner_w * 0.55, 0.012, 0.006, m['white'], face, 0.0012,
          -inner_w / 2 + 0.018 + inner_w * 0.275, -inner_h / 2 + 0.05)
    return body


def plate(scene, piece, size, depth, radius, m, parent=None):
    """The place the platform's official logo is laid on by the page; its face toward the camera."""
    obj = slab(scene, f'{piece}:GEO-plate', size, size, depth, radius, 0.006, [m['plate'], m['edge']], 12)
    obj['size'], obj['depth'], obj['radius'] = size, depth, radius
    obj.parent = parent
    return obj


def device(scene, piece, name, width, height, depth, radius, bezel, m, screen_material, segments=12):
    """A screen device: its body, a black glass front and the lit screen inside the glass."""
    body = slab(scene, name, width, height, depth, radius, min(0.012, depth * 0.28), [m['body'], m['edge']], segments)
    glass = panel(scene, f'{name}-glass', width - 0.01, height - 0.01, radius - 0.005, m['glass'], body, depth / 2 + 0.0004)
    face = panel(scene, f'{name}-screen', width - 2 * bezel, height - 2 * bezel, max(0.008, radius - bezel), screen_material,
                 glass, 0.0005)
    return body, face


def lights(scene, piece, target, reach=1.0):
    """Product light that casts no shadow at all (the owner's word of 2026-11-17: a shadow dulls the page): a soft
    key, a fill and a top strip that shape the forms, and two rim strips behind in the platform's colours."""
    t = Vector(target)
    area(scene, f'{piece}:LGT-key', t + Vector((-2.3, -2.7, 2.9)) * reach, t, 2.0, 2.0, 430 * reach ** 2, (1.0, 0.985, 0.96))
    area(scene, f'{piece}:LGT-fill', t + Vector((2.8, -2.4, 1.2)) * reach, t, 3.0, 3.0, 120 * reach ** 2, (0.96, 0.98, 1.0))
    area(scene, f'{piece}:LGT-top', t + Vector((0.2, 0.4, 3.0)) * reach, t, 2.6, 0.5, 140 * reach ** 2)
    area(scene, f'{piece}:LGT-rim-a', t + Vector((-2.0, 1.8, 1.3)) * reach, t, 0.5, 2.4, 700 * reach ** 2)
    area(scene, f'{piece}:LGT-rim-b', t + Vector((1.9, 1.6, 1.1)) * reach, t, 0.5, 2.4, 700 * reach ** 2)


def build_hero(scene):
    piece = 'hero'
    m = palette(piece)
    cam = camera(scene, piece, (0.85, -4.6, 1.3), (-0.18, 0.2, 0.55), 102)
    wide, wide_face = device(scene, piece, f'{piece}:GEO-wide', 1.2, 0.69, 0.036, 0.05, 0.026, m, m['screen_back'])
    stand(wide, (-0.62, 0.95, 0.52), 4, 22)
    speaker(scene, f'{piece}:GEO-wide-speaker', 1.148, 0.638, m['speaker_back'], wide_face, 0.46, -0.08)
    timeline(scene, piece, wide_face, 1.148, 0.638, m)
    for i, (location, lean, yaw, roll, size) in enumerate((((-0.34, 0.52, 0.9), 3, -8, 8, 0.8),
                                                          ((-0.2, 0.28, 0.3), 5, -16, -6, 0.9))):
        card = clip_card(scene, piece, f'{piece}:GEO-clip-{i}', 0.18 * size, 0.32 * size, m, m['screen_card'])
        stand(card, location, lean, yaw, roll)
    phone, phone_face = device(scene, piece, f'{piece}:GEO-phone', 0.44, 0.9, 0.05, 0.08, 0.018, m, m['screen'])
    stand(phone, (0.22, 0.0, 0.56), 4, -26)
    speaker(scene, f'{piece}:GEO-phone-speaker', 0.404, 0.864, m['speaker'], phone_face, 1.0)
    short_ui(scene, piece, phone_face, 0.404, 0.864, m)
    # the plate floats in front of the screen's top-left, its face square to the camera
    turn = phone.rotation_euler.to_matrix()
    corner = phone.location + turn @ Vector((-0.44 / 2 + 0.125, 0.9 / 2 - 0.13, 0.025))
    logo = plate(scene, piece, 0.2, 0.042, 0.05, m)
    logo.location = toward_camera(corner, cam, 0.22)
    logo.rotation_euler = cam.rotation_euler.copy()
    cam.data.dof.use_dof = True
    cam.data.dof.focus_object = phone
    cam.data.dof.aperture_fstop = 2.4
    lights(scene, piece, (-0.1, 0.15, 0.5))


def build_stack(scene):
    piece = 'stack'
    m = palette(piece)
    cam = camera(scene, piece, (0.0, -3.6, 1.55), (0.0, 0.0, 0.52), 122)
    turn = cam.rotation_euler.to_matrix()
    centre = Vector((0.03, -0.05, 0.56))
    # the two behind fan out in the picture's plane and turn away in depth, so their thickness shows
    for name, offset, roll, swing in (('back-left', (-0.19, 0.04, -0.09), 13, 16), ('back-right', (0.19, 0.02, -0.16), -11, -16)):
        card = clip_card(scene, piece, f'{piece}:GEO-{name}', 0.42, 0.74, m, m['screen_back'])
        card.rotation_euler = (turn @ Matrix.Rotation(math.radians(roll), 3, 'Z') @ Matrix.Rotation(math.radians(swing), 3, 'Y')).to_euler()
        card.location = centre + turn @ Vector(offset)
    front = slab(scene, f'{piece}:GEO-front', 0.44, 0.78, 0.03, 0.06, 0.008, [m['body'], m['edge']])
    front.rotation_euler = cam.rotation_euler.copy()
    front.location = centre
    face = panel(scene, f'{piece}:GEO-front-screen', 0.416, 0.756, 0.05, m['screen'], front, 0.0155)
    panel(scene, f'{piece}:UI-front-caption', 0.2, 0.02, 0.01, m['white'], face, 0.0012, -0.208 + 0.03 + 0.1, -0.378 + 0.11)
    panel(scene, f'{piece}:UI-front-bar', 0.36, 0.008, 0.004, m['bar'], face, 0.0012, 0, -0.378 + 0.05)
    plate(scene, piece, 0.21, 0.036, 0.052, m, parent=face).location = (0, 0.03, 0.019)
    cam.data.dof.use_dof = True
    cam.data.dof.focus_object = front
    cam.data.dof.aperture_fstop = 4.0
    lights(scene, piece, (0.0, 0.0, 0.5), 0.9)


def build_screen(scene):
    piece = 'screen'
    m = palette(piece)
    camera(scene, piece, (0.9, -3.9, 1.35), (0.0, 0.0, 0.43), 108)
    tab, face = device(scene, piece, f'{piece}:GEO-wide', 1.10, 0.64, 0.036, 0.048, 0.022, m, m['screen'])
    stand(tab, (0.0, 0.0, 0.44), 6, 14)
    speaker(scene, f'{piece}:GEO-speaker', 1.056, 0.596, m['speaker'], face, 0.55)
    play = panel(scene, f'{piece}:UI-play', 0.15, 0.15, 0.0749, m['white'], face, 0.0014, 0, 0.06)
    triangle(scene, f'{piece}:UI-play-mark', 0.05, m['ink'], play, 0.0012, 0.004)
    timeline(scene, piece, face, 1.056, 0.596, m, cuts=((0.12, 0.27), (0.43, 0.56), (0.71, 0.86)))
    lights(scene, piece, (0.0, 0.1, 0.45))


BUILDERS = {'hero': build_hero, 'stack': build_stack, 'screen': build_screen}


# ── grading, rendering, measuring ───────────────────────────────────────────────────────────────────────────────

def fresh_scene(piece):
    name = PREFIX + piece
    scene = bpy.data.scenes.get(name) or bpy.data.scenes.new(name)
    for obj in list(scene.collection.all_objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    width, height = SIZES[piece]
    render = scene.render
    render.engine = 'CYCLES'
    render.resolution_x, render.resolution_y, render.resolution_percentage = width, height, 100
    render.film_transparent = True
    render.image_settings.file_format = 'PNG'
    render.image_settings.color_mode = 'RGBA'
    render.image_settings.color_depth = '8'
    cycles = scene.cycles
    cycles.device = 'GPU'
    cycles.use_adaptive_sampling = True
    cycles.adaptive_threshold = 0.006
    cycles.use_denoising = True
    cycles.denoiser = 'OPENIMAGEDENOISE'
    cycles.max_bounces, cycles.diffuse_bounces, cycles.glossy_bounces = 12, 4, 6
    cycles.transmission_bounces, cycles.transparent_max_bounces = 12, 16
    cycles.caustics_reflective = cycles.caustics_refractive = False
    cycles.blur_glossy = 0.6
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = 0.0
    scene.display_settings.display_device = 'sRGB'
    world = bpy.data.worlds.get(PREFIX + 'world') or bpy.data.worlds.new(PREFIX + 'world')
    world.use_nodes = True
    background = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    background.inputs['Color'].default_value = (0.62, 0.63, 0.66, 1.0)
    background.inputs['Strength'].default_value = 0.35
    scene.world = world
    return scene


def grade(scene, piece, platform):
    p = PLATFORMS[platform]
    if p['dark']:
        restyle(f'{piece}:MAT-body', (0.012, 0.012, 0.014, 1), 0.32, 0.0, 0.85)
        restyle(f'{piece}:MAT-edge', (0.2, 0.2, 0.22, 1), 0.28, 1.0, 0.0)
    else:
        restyle(f'{piece}:MAT-body', (0.86, 0.865, 0.88, 1), 0.36, 0.0, 0.55)
        restyle(f'{piece}:MAT-edge', (0.9, 0.91, 0.92, 1), 0.24, 1.0, 0.0)
    stops = p['screen']
    # the short wears the platform in full; the long video behind it and the clips on the way, quieter
    shades = {f'{piece}:MAT-screen': tuple(mute(c, 0.6) for c in stops) if piece == 'screen' else stops,
              f'{piece}:MAT-screen-back': tuple(mute(c, 0.58) for c in stops),
              f'{piece}:MAT-screen-card': tuple(mute(c, 0.22) for c in stops)}
    for name, colours in shades.items():
        set_ramp(bpy.data.materials[name].node_tree.nodes['grade'], colours)
    # the speaker is a shade of the picture behind it: darker on a light platform, lighter on a dark one
    front = shades[f'{piece}:MAT-screen'][1]
    for name, base in ((f'{piece}:MAT-speaker', front), (f'{piece}:MAT-speaker-back', mute(stops[1], 0.58))):
        mat = bpy.data.materials.get(name)
        if mat is not None:
            tone = speaker_tone(base, p['dark'])
            next(n for n in mat.node_tree.nodes if n.type == 'EMISSION').inputs['Color'].default_value = rgba(tone)
    start, end = p['bar']
    set_ramp(bpy.data.materials[f'{piece}:MAT-ui-bar'].node_tree.nodes['grade'], (start, start, end), 1.0, [0.0, 0.75, 1.0])
    for side, hex_value in zip(('a', 'b'), p['rim']):
        bpy.data.objects[f'{piece}:LGT-rim-{side}'].data.color = linear(hex_value)


def render(scene, path, preview):
    scene.cycles.samples = 64 if preview else 512
    scene.render.resolution_percentage = 50 if preview else 100
    scene.render.filepath = str(path)
    window = bpy.context.window_manager.windows[0]
    with bpy.context.temp_override(window=window):
        bpy.ops.render.render(write_still=True, scene=scene.name)


def anchor(scene, piece):
    """Where the plate's face lands in the picture, as fractions of its width and height (top-left origin)."""
    logo = bpy.data.objects.get(f'{piece}:GEO-plate')
    if logo is None:
        return None
    scene.view_layers[0].update()
    size, depth, radius = logo['size'], logo['depth'], logo['radius']
    points = []
    for x, y in ((-size / 2, -size / 2), (size / 2, -size / 2), (size / 2, size / 2), (-size / 2, size / 2)):
        p = world_to_camera_view(scene, scene.camera, logo.matrix_world @ Vector((x, y, depth / 2)))
        points.append((p.x, 1 - p.y))
    xs, ys = zip(*points)
    return {'x': round(min(xs), 5), 'y': round(min(ys), 5), 'w': round(max(xs) - min(xs), 5),
            'h': round(max(ys) - min(ys), 5), 'radius': round(radius / size, 4)}


def ends_of(scene, obj):
    """A flat panel's two ends along its width, through its middle, in the picture (top-left origin)."""
    xs = [vertex.co.x for vertex in obj.data.vertices]
    points = []
    for x in (min(xs), max(xs)):
        p = world_to_camera_view(scene, scene.camera, obj.matrix_world @ Vector((x, 0, 0)))
        points.append((p.x, 1 - p.y))
    return points


def track_of(scene, piece):
    """Where the long video's timeline runs in the picture and where its cuts sit along it, as fractions of the
    picture (top-left origin) and of the line: the page runs its playhead and lights the cuts there (`art.tsx`)."""
    track = bpy.data.objects.get(f'{piece}:UI-wide-track')
    if track is None:
        return None
    scene.view_layers[0].update()
    (x0, y0), (x1, y1) = ends_of(scene, track)
    length2 = (x1 - x0) ** 2 + (y1 - y0) ** 2

    def along(point):
        return ((point[0] - x0) * (x1 - x0) + (point[1] - y0) * (y1 - y0)) / length2

    cuts = []
    while (cut := bpy.data.objects.get(f'{piece}:UI-wide-cut-{len(cuts)}')) is not None:
        start, end = ends_of(scene, cut)
        cuts.append([round(along(start), 4), round(along(end), 4)])
    return {'x0': round(x0, 5), 'y0': round(y0, 5), 'x1': round(x1, 5), 'y1': round(y1, 5), 'cuts': cuts}


def measured_of(scene, piece):
    """What the page places on a piece: its plate (hero, stack), or its timeline (screen)."""
    return anchor(scene, piece) if piece != 'screen' else track_of(scene, piece)


def seen_first(scene, point):
    """What the camera sees first on its way to a point of the scene, or None."""
    origin = scene.camera.matrix_world.translation
    hit, _, _, _, obj, _ = scene.ray_cast(scene.view_layers[0].depsgraph, origin, (point - origin).normalized())
    return obj if hit else None


def in_frame(scene, point):
    """A point of the scene as fractions of the picture (top-left origin)."""
    p = world_to_camera_view(scene, scene.camera, point)
    return [round(p.x, 5), round(1 - p.y, 5)]


def speaker_probes(scene, piece):
    """For each speaker of a piece, a point on them and a point of the picture beside them, both seen by the camera
    with nothing in front. The page's test reads every served picture at the two and holds them apart, so a speaker
    nobody can see does not ship again (ISSUES ME-142)."""
    scene.view_layers[0].update()
    probes = []
    for shoulders in sorted((o for o in scene.collection.all_objects if o.name.endswith('speaker-shoulders')), key=lambda o: o.name):
        head = bpy.data.objects.get(shoulders.name.replace('-shoulders', '-head'))
        screen_face = shoulders.parent
        if head is None or screen_face is None:
            continue
        # the head's middle: a screen draws its timeline across the shoulders, and out of focus that line bleeds over them
        on = next((p for p, part in ((head.matrix_world @ Vector((0, 0, 0)), head), (shoulders.matrix_world @ Vector((0, 0, 0)), shoulders))
                   if seen_first(scene, p) == part), None)
        # close beside the head, well inside the screen: nearer its edge a blurred frame bleeds in too
        reach = head.dimensions.x * 1.1
        around = (Vector((-reach, 0, 0)), Vector((reach, 0, 0)), Vector((0, head.dimensions.y * 1.2, 0)))
        beside = next((p for p in (head.matrix_world @ offset for offset in around) if seen_first(scene, p) == screen_face), None)
        if on is not None and beside is not None:
            probes.append({'on': in_frame(scene, on), 'beside': in_frame(scene, beside)})
    return probes


def keep(piece, measured, anchors_out, probes=None):
    """A piece's measurement into the page's JSON, the other pieces' left as they are."""
    if not anchors_out or not measured:
        return
    target = Path(anchors_out)
    known = json.loads(target.read_text(encoding='utf-8')) if target.exists() else {}
    known[piece] = measured
    speakers = known.setdefault('speakers', {})
    if probes:
        speakers[piece] = probes
    else:
        speakers.pop(piece, None)
    target.write_text(json.dumps(known, indent=2) + '\n', encoding='utf-8')


def run(piece, platform, out, preview=False, rebuild=False, anchors_out=None):
    scene = bpy.data.scenes.get(PREFIX + piece)
    if rebuild or scene is None or not scene.collection.all_objects:
        scene = fresh_scene(piece)
        BUILDERS[piece](scene)
    grade(scene, piece, platform)
    render(scene, out, preview)
    measured = measured_of(scene, piece)
    keep(piece, measured, anchors_out, speaker_probes(scene, piece))
    print(json.dumps({'piece': piece, 'platform': platform, 'out': str(out), 'anchor': measured}))


def measure(piece, anchors_out):
    """A piece's measurement written to the page's JSON with nothing rendered: the scene is built, measured and kept."""
    scene = fresh_scene(piece)
    BUILDERS[piece](scene)
    measured = measured_of(scene, piece)
    probes = speaker_probes(scene, piece)
    keep(piece, measured, anchors_out, probes)
    print(json.dumps({'piece': piece, 'anchor': measured, 'speakers': probes}))


JOBS = {
    'hero': tuple(PLATFORMS),
    'stack': tuple(PLATFORMS),
    # the one-video band wears the platform shown too (the owner's word of 2026-11-17), its long video quieter
    'screen': tuple(PLATFORMS),
}


def render_piece(piece, out_dir, anchors_out=None, preview=False):
    """Every platform of one piece, the scene built once: one call over the socket, about a minute on the GPU."""
    for i, platform in enumerate(JOBS[piece]):
        run(piece, platform, str(Path(out_dir) / f'{piece}-{platform}.png'), preview=preview, rebuild=(i == 0),
            anchors_out=anchors_out)


def cleanup():
    """Remove every scene and block this script made, so the open file is as it was."""
    for scene in [s for s in bpy.data.scenes if s.name.startswith(PREFIX)]:
        for obj in list(scene.collection.all_objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.scenes.remove(scene)
    mine = tuple(f'{piece}:' for piece in BUILDERS) + (PREFIX,)
    for blocks in (bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras, bpy.data.worlds):
        for block in [b for b in blocks if b.name.startswith(mine) and b.users == 0]:
            blocks.remove(block)
    print('cleaned', [s.name for s in bpy.data.scenes])


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(argv) >= 3:
        run(argv[0], argv[1], argv[2], preview='preview' in argv[3:], rebuild=True)

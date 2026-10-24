"""The factory's materials: one material per role, two moods.

White and Dark share every mesh, the rig and the camera (brief); a mood only
rewrites the inputs of the same materials. So `apply_mood("dark")` is the whole
switch, and a part never needs to know which mood it is in.
"""

import bpy

from . import config
from .util import hex_color

ROLES = ("body", "accent", "metal", "belt", "bed", "box", "symbol", "success", "success_mark",
         "glow", "gate_glow", "cable", "pad", "interior", "logo", "gate")
GLOWING = ("glow", "gate_glow")
GATE_PEAK = 9.0  # the gate's emission when a cube is processed inside it


def _principled(material):
    return next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def _set_input(node, name: str, value) -> None:
    socket = node.inputs.get(name)
    if socket is not None:
        socket.default_value = value


def _logo_gradient(material) -> None:
    """A radial ramp across the logo face: cream at the core, peach, then pink at the rim (the brand mark's own gradient)."""
    nodes, links = material.node_tree.nodes, material.node_tree.links
    coords = nodes.new("ShaderNodeTexCoord")
    shift = nodes.new("ShaderNodeVectorMath")
    shift.operation = "SUBTRACT"
    shift.name = "LogoCentre"
    scale = nodes.new("ShaderNodeVectorMath")
    scale.operation = "MULTIPLY"
    scale.name = "LogoSpread"
    length = nodes.new("ShaderNodeVectorMath")
    length.operation = "LENGTH"
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.name = "LogoRamp"
    ramp.color_ramp.elements.new(0.55)
    links.new(coords.outputs["Object"], shift.inputs[0])
    links.new(shift.outputs["Vector"], scale.inputs[0])
    links.new(scale.outputs["Vector"], length.inputs[0])
    links.new(length.outputs["Value"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], _principled(material).inputs["Base Color"])
    width = config.LOGO_WIDTH
    shift.inputs[1].default_value = (-0.04 * width, 0.56 * width, 0.0)
    scale.inputs[1].default_value = (1.0 / (0.62 * width), 1.0 / (0.62 * width), 0.0)


def build_materials() -> dict:
    """Create (or reuse) one material per role; returns {role: material}."""
    made = {}
    for role in ROLES:
        name = f"UwU_{role}"
        material = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        material.use_nodes = True
        if role == "logo" and material.node_tree.nodes.get("LogoRamp") is None:
            _logo_gradient(material)
        made[role] = material
    return made


def apply_mood(materials: dict, mood: str) -> None:
    """Rewrite every role's inputs for `mood` ("white" or "dark"), from its moods/<mood>.json."""
    data = config.mood(mood)
    palette = data["palette"]
    for role, material in materials.items():
        roughness, metallic, coat, subsurface, emission = data["finish"][role]
        node = _principled(material)
        colour_key = {"gate_glow": "glow", "logo": "logo_mid"}.get(role, role)
        colour = hex_color(palette[colour_key])
        if not node.inputs["Base Color"].is_linked:
            node.inputs["Base Color"].default_value = colour
        _set_input(node, "Roughness", roughness)
        _set_input(node, "Metallic", metallic)
        _set_input(node, "Coat Weight", coat)
        _set_input(node, "Coat Roughness", 0.12)
        _set_input(node, "Subsurface Weight", subsurface)
        _set_input(node, "Subsurface Radius", (0.12, 0.08, 0.06))
        _set_input(node, "Subsurface Scale", 0.05)
        _set_input(node, "Emission Color", colour if role in GLOWING else (0.0, 0.0, 0.0, 1.0))
        _set_input(node, "Emission Strength", emission)
        material.diffuse_color = colour  # viewport only
    ramp = materials["logo"].node_tree.nodes["LogoRamp"].color_ramp
    for element, key in zip(ramp.elements, ("logo_core", "logo_mid", "logo_edge")):
        element.color = hex_color(palette[key])


def gate_emission_socket(materials: dict):
    """The input the gate pulse is keyed on."""
    return _principled(materials["gate_glow"]).inputs["Emission Strength"]

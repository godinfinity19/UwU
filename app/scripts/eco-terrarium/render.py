"""
Render the terrarium (ISSUES PRD-16) without opening Blender's window.

    python render.py <out.png> [size] [samples]        # a background `bpy` (pip install bpy)
    blender -b -P render.py -- <out.png> [size] [samples]

Defaults: 1120 px square (the hero's still at twice its CSS size), 256 samples.
The picture is transparent: the page's own sky shows through the glass. To judge
it against that sky, composite it with `oversky.py`.

In Blender's UI (or through Blender MCP's `execute_blender_code`) run
`terrarium.build()` instead: it builds into its own scene and touches nothing else.
"""

import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402

import terrarium  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
if not args:
    raise SystemExit("usage: render.py <out.png> [size] [samples]")
out = os.path.abspath(args[0])
size = int(args[1]) if len(args) > 1 else 1120
samples = int(args[2]) if len(args) > 2 else 256

scene = terrarium.build(new_scene=True)
scene.render.resolution_x = size
scene.render.resolution_y = size
scene.cycles.samples = samples
scene.render.filepath = out
started = time.time()
bpy.ops.render.render(write_still=True, scene=scene.name)
print(f"rendered {out} in {time.time() - started:.0f} s at {size} px, {samples} samples")

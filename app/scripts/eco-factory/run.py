"""Build the factory in the Blender that is open (its UI, or MCP's execute_blender_code).

    import runpy; runpy.run_path(r"<repo>/app/scripts/eco-factory/run.py", run_name="__main__")

or, after that once, `run(mood="dark")`. The package is re-imported fresh on
every run, so edits to `factory/*.py` take effect without restarting Blender.
"""

import importlib
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def fresh(module: str = "factory.build"):
    """Import `module` from this folder, dropping any cached copy of the package first."""
    for name in [m for m in sys.modules if m == "factory" or m.startswith("factory.")]:
        del sys.modules[name]
    if str(HERE) not in sys.path:
        sys.path.insert(0, str(HERE))
    return importlib.import_module(module)


def run(mood: str = "white", engine: str = "BLENDER_EEVEE", size: int | None = None, samples: int = 64) -> dict:
    build = fresh()
    return build.build(mood=mood, engine=engine, size=size or build.C.HERO_SIZE, samples=samples)


if __name__ == "__main__":
    print(run())

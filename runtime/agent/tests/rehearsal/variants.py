#!/usr/bin/env python3
"""Two more images for a rehearsal's registry, of the layers of the one it holds (`images.sh`) under other settings, so
each has a digest of its own and nothing more is brought from outside: `newer` runs as the first does, as another version
of the engine would, and `elsewhere` listens at another port, so it comes up and never answers where the agent asks.

USAGE  python3 variants.py <folder>     says their digests in <folder>/variants.json
"""

import hashlib
import json
import pathlib
import sys

VARIANTS = {"newer": "UWU_REHEARSAL=newer", "elsewhere": "N8N_PORT=5679"}


def keep(blobs: pathlib.Path, said: dict) -> dict:
    """The document kept under its own digest, and how another names it."""
    content = json.dumps(said, separators=(",", ":")).encode()
    digest = hashlib.sha256(content).hexdigest()
    (blobs / digest).write_bytes(content)
    return {"digest": f"sha256:{digest}", "size": len(content)}


def main() -> None:
    folder = pathlib.Path(sys.argv[1])
    blobs = folder / "blobs/sha256"

    def read(named: dict) -> dict:
        return json.loads((blobs / named["digest"].removeprefix("sha256:")).read_text())

    of_every_machine = read(json.loads((folder / "index.json").read_text())["manifests"][0])["manifests"]
    # the one that was brought: the registry it is from names every machine's, and gives this one's alone
    [manifest] = [read(one) for one in of_every_machine if (blobs / one["digest"].removeprefix("sha256:")).is_file()]
    config = read(manifest["config"])
    digests = {}
    for name, setting in VARIANTS.items():
        other = config | {"config": config["config"] | {"Env": [*config["config"]["Env"], setting]}}
        digests[name] = keep(blobs, manifest | {"config": manifest["config"] | keep(blobs, other)})["digest"]
    (folder / "variants.json").write_text(json.dumps(digests))


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""What the registry of a rehearsal holds (`images.sh`), by what each image is there for, and four more made of the
layers of the first under other settings, so each has a digest of its own and nothing more is brought from outside:

  first     n8n, as its makers published it
  another   runs as the first does, as a version would that leaves the engine's data as it was
  later     n8n in a version that moves the engine's data on, as its makers published it
  broken    runs as a user it does not have: it is brought as the others are, and Docker cannot start it
  media     answers where the agent asks the media service whether it is well, which is all a rehearsal asks of one
  mute      the same at another port: it comes up, and never answers where the agent asks

USAGE  python3 variants.py <folder> <first> <later>     two versions of n8n; says the digests in <folder>/digests.json
"""

import hashlib
import json
import pathlib
import sys

ANSWERS = "require('http').createServer((_, answer) => answer.end('well')).listen(process.env.PORT)"
# as an image of its own would be: what its file has the voice cleaner run comes after this, and is not looked at
SERVICE = {"Entrypoint": ["tini", "--", "node", "-e", ANSWERS]}
VARIANTS = {
    "another": ({}, "UWU_REHEARSAL=another"),
    "broken": ({"User": "nobody-here"}, "UWU_REHEARSAL=broken"),
    "media": (SERVICE, "PORT=8080"),
    "mute": (SERVICE, "PORT=8081"),
}


def keep(blobs: pathlib.Path, said: dict) -> dict:
    """The document kept under its own digest, and how another names it."""
    content = json.dumps(said, separators=(",", ":")).encode()
    digest = hashlib.sha256(content).hexdigest()
    (blobs / digest).write_bytes(content)
    return {"digest": f"sha256:{digest}", "size": len(content)}


def main() -> None:
    folder = pathlib.Path(sys.argv[1])
    blobs = folder / "blobs/sha256"
    first, later = (json.loads((folder / f"{version}.json").read_text())["manifests"][0] for version in sys.argv[2:])

    def read(named: dict) -> dict:
        return json.loads((blobs / named["digest"].removeprefix("sha256:")).read_text())

    of_every_machine = read(first)["manifests"]
    # the one that was brought: the registry it is from names every machine's, and gives this one's alone
    [manifest] = [read(one) for one in of_every_machine if (blobs / one["digest"].removeprefix("sha256:")).is_file()]
    config = read(manifest["config"])
    digests = {"first": first["digest"], "later": later["digest"]}
    for name, (run, setting) in VARIANTS.items():
        settings = config["config"] | run | {"Env": [*config["config"]["Env"], setting]}
        made = keep(blobs, config | {"config": settings})
        digests[name] = keep(blobs, manifest | {"config": manifest["config"] | made})["digest"]
    (folder / "digests.json").write_text(json.dumps(digests))


if __name__ == "__main__":
    main()

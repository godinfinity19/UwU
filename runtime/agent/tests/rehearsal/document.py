#!/usr/bin/env python3
"""Writes the first-boot document of a rehearsal: the product's own (`tests/contract/first-boot`), with the product and
its registry stood in for on the host itself, since a machine made for this has no route to them, and a look at what
comes of it at every boot (`stand.sh`). cloud-init takes it whole, in the container `run.sh` starts, or on any Ubuntu
24.04 made for this and thrown away after, which must reach Ubuntu's archive, and ghcr.io for the engine's image
(`images.sh`). Its power may be cut at any moment of it.

USAGE  python3 runtime/agent/tests/rehearsal/document.py <program> > user-data
"""

import base64
import gzip
import hashlib
import json
import pathlib
import sys

HERE = pathlib.Path(__file__).parent
SIGNER = HERE / "../../../ops/tests/contract/hosting/rfc8032-test-1.json"
ON_HOST = "/opt/uwu-rehearsal"
OURS = ("door.py", "release.py", "images.sh", "stand.sh", "look.sh")


def on_host(name: str, content: bytes) -> dict:
    packed = base64.b64encode(gzip.compress(content, mtime=0)).decode()
    return {"path": f"{ON_HOST}/{name}", "owner": "root:root", "permissions": "0644", "encoding": "gz+b64", "content": packed}


def document(program: bytes) -> dict:
    fixture = json.loads((HERE / "../contract/first-boot/prepared.json").read_text())
    given = fixture["given"]
    digest = hashlib.sha256(program).hexdigest()
    product = json.loads(fixture["document"].removeprefix("#cloud-config\n").replace(given["program"], digest))
    names = f"{given['door'].removeprefix('https://')} {given['reader']['registry']}"
    known = given | {"seedHex": json.loads(SIGNER.read_text())["seedHex"]}
    ours = [
        *(on_host(name, (HERE / name).read_bytes()) for name in OURS),
        on_host("given.json", json.dumps(known).encode()),
        on_host(f"uwu-agent-{digest}", program),
    ]
    return product | {
        "write_files": [*product["write_files"], *ours],
        "runcmd": [f"sh {ON_HOST}/stand.sh {names}", *product["runcmd"]],
    }


if __name__ == "__main__":
    print("#cloud-config\n" + json.dumps(document(pathlib.Path(sys.argv[1]).read_bytes())))

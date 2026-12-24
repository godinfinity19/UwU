#!/usr/bin/env python3
"""Writes the first-boot document of a rehearsal: the product's own (`tests/contract/first-boot`), with the product
stood in for on the host itself, since a machine made for this has no route to it. cloud-init runs it whole, in the
container `run.sh` starts, or on any Ubuntu 24.04 made for this and thrown away after.

USAGE  python3 runtime/agent/tests/rehearsal/document.py <program> > user-data
"""

import base64
import gzip
import hashlib
import json
import pathlib
import sys

HERE = pathlib.Path(__file__).parent
ON_HOST = "/opt/uwu-rehearsal"


def on_host(name: str, content: bytes) -> dict:
    packed = base64.b64encode(gzip.compress(content, mtime=0)).decode()
    return {"path": f"{ON_HOST}/{name}", "owner": "root:root", "permissions": "0644", "encoding": "gz+b64", "content": packed}


def document(program: bytes) -> dict:
    fixture = json.loads((HERE / "../contract/first-boot/prepared.json").read_text())
    given = fixture["given"]
    product = json.loads(fixture["document"].removeprefix("#cloud-config\n"))
    [command] = product["runcmd"]
    digest = hashlib.sha256(program).hexdigest()
    ours = [on_host(name, (HERE / name).read_bytes()) for name in ("door.py", "stand.sh", "look.sh")]
    return {
        "write_files": [*product["write_files"], *ours, on_host(f"uwu-agent-{digest}", program)],
        "runcmd": [
            f"sh {ON_HOST}/stand.sh {given['door'].removeprefix('https://')}",
            command.replace(given["program"], digest),
            f"bash {ON_HOST}/look.sh",
        ],
    }


if __name__ == "__main__":
    print("#cloud-config\n" + json.dumps(document(pathlib.Path(sys.argv[1]).read_bytes())))

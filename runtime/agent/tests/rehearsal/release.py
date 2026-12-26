#!/usr/bin/env python3
"""Issues one release of a rehearsal for the door beside it to offer, as Rust Ops does (`runtime/ops/src/issue.rs`): every
component installed, then every one started again, going back to the last release that was well. It is signed with the
published test key whose public half the document gives the host (RFC 8032, `tests/contract/hosting`), or by whoever holds
another seed.

USAGE  python3 release.py <number> <the engine's image> [<the media service's>] [--seed <in hex>]
       an image by what it is there for (`variants.py`)
"""

import argparse
import hashlib
import json
import pathlib
import subprocess
import tempfile
import time

HERE = pathlib.Path(__file__).parent
GIVEN = json.loads((HERE / "given.json").read_text())
RELEASES = HERE / "releases"
DIGESTS = HERE / "images/digests.json"
COMPONENTS = ("engine", "media", "vault-runtime")
VALID_FOR_MS = 23 * 3_600_000
# an Ed25519 private key in PKCS#8, up to its seed
ED25519 = bytes.fromhex("302e020100300506032b657004220420")


def manifest(number: int, stack: str) -> str:
    well = [int(ended.stem) for ended in RELEASES.glob("*.ended") if ended.read_text() == "healthy"]
    return "\n".join(
        [
            "uwu-release 1",
            f"release r{number}",
            f"target {GIVEN['server']}",
            "generation 1",
            f"sequence {number}",
            f"expires {time.time_ns() // 1_000_000 + VALID_FOR_MS}",
            f"digest {hashlib.sha256(stack.encode()).hexdigest()}",
            f"size {len(stack.encode())}",
            "agent 0.1.0 -",
            f"rollback {f'r{max(well)}' if well else '-'}",
            *(f"{action} {component}" for action in ("install", "restart") for component in COMPONENTS),
            "",
        ]
    )


def signature(text: str, seed: str) -> str:
    with tempfile.TemporaryDirectory() as folder:
        key, message = pathlib.Path(folder, "key"), pathlib.Path(folder, "message")
        key.write_bytes(ED25519 + bytes.fromhex(seed))
        message.write_text(text)
        sign = ["openssl", "pkeyutl", "-sign", "-rawin", "-keyform", "DER", "-inkey", str(key), "-in", str(message)]
        return subprocess.run(sign, check=True, capture_output=True).stdout.hex()


def stack_of(engine: str, media: str | None) -> str:
    registry, digests = GIVEN["reader"]["registry"], json.loads(DIGESTS.read_text())
    images = [f"engine n8n {registry}/n8n-io/n8n@{digests[engine]}"]
    if media:
        images.append(f"media media {registry}/uwumat9/media@{digests[media]}")
    return "\n".join(["uwu-stack 1", *images, ""])


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("number", type=int)
    parser.add_argument("engine")
    parser.add_argument("media", nargs="?")
    parser.add_argument("--seed", default=GIVEN["seedHex"])
    asked = parser.parse_args()
    stack = stack_of(asked.engine, asked.media)
    text = manifest(asked.number, stack)
    issued = RELEASES / f"{asked.number}.json"
    partial = issued.with_suffix(".partial")
    partial.write_text(json.dumps({"manifest": text, "signature": signature(text, asked.seed), "artifact": stack}))
    partial.rename(issued)


if __name__ == "__main__":
    main()

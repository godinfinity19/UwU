#!/usr/bin/env python3
"""Prints the SCRAM-SHA-256 verifier of the password on standard input, for `alter role ... password '<verifier>'`.

The journal's password is made on Rust Ops' host and stays there (ADR-192): the database is handed this verifier, from
which the password cannot be read back, and Postgres keeps a password handed in this form as it is (CREATE ROLE,
"PASSWORD"). The verifier is RFC 5802's, in Postgres' own spelling (RFC 5803, pg_authid.rolpassword):
SCRAM-SHA-256$<iterations>:<salt>$<StoredKey>:<ServerKey>. A password of printable ASCII is its own SASLprep, so no
normalisation is needed; any other is refused. One line end is dropped, as the program drops it from its credential.

    python3 -I scram-verifier.py < /run/.../journal-password
"""

import base64
import hashlib
import hmac
import os
import sys

# Postgres' default, `scram_iterations`
ITERATIONS = 4096
SALT_BYTES = 16
# the program's own ceiling (JournalPassword)
PASSWORD_MAX = 1024


def verifier(password: bytes, salt: bytes) -> str:
    salted = hashlib.pbkdf2_hmac("sha256", password, salt, ITERATIONS)
    client_key = hmac.new(salted, b"Client Key", "sha256").digest()
    stored_key = hashlib.sha256(client_key).digest()
    server_key = hmac.new(salted, b"Server Key", "sha256").digest()

    def b64(raw: bytes) -> str:
        return base64.b64encode(raw).decode("ascii")

    return f"SCRAM-SHA-256${ITERATIONS}:{b64(salt)}${b64(stored_key)}:{b64(server_key)}"


def main() -> int:
    password = sys.stdin.buffer.read(PASSWORD_MAX + 2)
    if password.endswith(b"\n"):
        password = password[:-1]
    if not 1 <= len(password) <= PASSWORD_MAX or not all(0x21 <= byte <= 0x7E for byte in password):
        print("a password of 1 to 1,024 printable ASCII characters, without spaces", file=sys.stderr)
        return 65
    print(verifier(password, os.urandom(SALT_BYTES)))
    return 0


if __name__ == "__main__":
    sys.exit(main())

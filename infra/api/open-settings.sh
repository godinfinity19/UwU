#!/bin/sh
# Open the settings the site sealed for this server, once. Needs openssl and python3 (Ubuntu 24.04 has both).
#
#   sudo sh open-settings.sh <private-key.pem> <row.json> <folder>
#
# <row.json> is the text of the sealed row, as the database holds it. Each value becomes <folder>/<NAME>, mode 0400,
# with no newline added; the folder is 0700 and appears whole or not at all. Names are printed, never a value.
set -eu
[ "$#" -eq 3 ] || {
  echo 'usage: sh open-settings.sh <private-key.pem> <row.json> <folder>' >&2
  exit 2
}
exec python3 -I - "$@" <<'PYTHON'
import base64, hashlib, json, os, re, shutil, signal, subprocess, sys, tempfile

private_key, row_file, folder = sys.argv[1:4]
folder = os.path.abspath(folder)


def refuse(why):
    sys.exit("open-settings: " + why)


def openssl(*args, data=None):
    done = subprocess.run(["openssl", *args], input=data, capture_output=True)
    return done.stdout if done.returncode == 0 else None


def read_row():
    with open(row_file, encoding="utf-8") as handle:
        try:
            row = json.load(handle)
        except ValueError:
            refuse("the row is not JSON")
    if not isinstance(row, dict) or row.get("v") != 1:
        refuse("the row is not of version 1")
    public = openssl("pkey", "-in", private_key, "-pubout", "-outform", "DER")
    if public is None:
        refuse("the private key cannot be read")
    if row.get("lock") != hashlib.sha256(public).hexdigest():
        refuse("the row was sealed for another lock than this private key's")
    sealed, absent = row.get("sealed"), row.get("absent")
    if not isinstance(sealed, dict) or not isinstance(absent, list):
        refuse("the row lacks its lists")
    names = [*sealed, *absent]
    if not all(isinstance(name, str) and re.fullmatch(r"[A-Z][A-Z0-9_]*", name) for name in names):
        refuse("the row holds a name that is not a setting's name")
    return sealed, absent


def open_value(name, text):
    try:
        block = base64.b64decode(text, validate=True)
    except (ValueError, TypeError):
        block = None
    value = block and openssl(
        "pkeyutl", "-decrypt", "-inkey", private_key,
        "-pkeyopt", "rsa_padding_mode:oaep",
        "-pkeyopt", "rsa_oaep_md:sha256",
        "-pkeyopt", "rsa_mgf1_md:sha256",
        data=block,
    )
    if value is None:
        refuse(name + " cannot be opened")
    return value


def write(path, value):
    handle = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o400)
    with os.fdopen(handle, "wb") as out:
        os.fchmod(out.fileno(), 0o400)
        out.write(value)
        out.flush()
        os.fsync(out.fileno())


def main():
    if os.path.lexists(folder) and (os.path.islink(folder) or not os.path.isdir(folder) or os.listdir(folder)):
        refuse(folder + " holds something, or is not a folder: it is not overwritten")
    sealed, absent = read_row()
    # a stop from outside unwinds as an error does, so the half-written folder is removed
    for number in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(number, lambda *_: refuse("stopped"))
    temporary = tempfile.mkdtemp(prefix=".opening-", dir=os.path.dirname(folder))
    try:
        for name, text in sealed.items():
            write(os.path.join(temporary, name), open_value(name, text))
        os.rename(temporary, folder)
    finally:
        shutil.rmtree(temporary, ignore_errors=True)
    for name in sealed:
        print(name, "opened")
    for name in absent:
        print(name, "absent")


main()
PYTHON

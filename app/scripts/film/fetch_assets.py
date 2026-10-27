"""Downloads the free assets the films use into ./assets (kept out of git), checking each file.

    python fetch_assets.py

- IBM Plex Sans Arabic, the brand's one face (SIL Open Font License 1.1), from google/fonts.
- Poly Haven's "Brown Photostudio 02" HDRI at 2k (CC0), the studio light around the clay world.
"""
import hashlib
import sys
import urllib.request
from pathlib import Path

ASSETS = Path(__file__).resolve().parent / "assets"
FONTS = "https://raw.githubusercontent.com/google/fonts/main/ofl/ibmplexsansarabic/"
FILES = [  # name, url, md5 of the file the film was made with (None: a licence text, not checked)
    ("IBMPlexSansArabic-Regular.ttf", FONTS + "IBMPlexSansArabic-Regular.ttf", "f36223390481fdcdd0f763436b39c63a"),
    ("IBMPlexSansArabic-Medium.ttf", FONTS + "IBMPlexSansArabic-Medium.ttf", "8ec2dc1fde6b217025b23890422f1e70"),
    ("IBMPlexSansArabic-SemiBold.ttf", FONTS + "IBMPlexSansArabic-SemiBold.ttf", "ab61f0dde312b4f0b8b11ada99026373"),
    ("OFL.txt", FONTS + "OFL.txt", None),
    ("brown_photostudio_02_2k.exr", "https://dl.polyhaven.org/file/ph-assets/HDRIs/exr/2k/brown_photostudio_02_2k.exr",
     "9c5514879eb48ead00b1bcf0cf0549f6"),
]


def main():
    ASSETS.mkdir(exist_ok=True)
    changed = []
    for name, url, md5 in FILES:
        path = ASSETS / name
        if not path.exists():
            with urllib.request.urlopen(url, timeout=120) as r:
                path.write_bytes(r.read())
        digest = hashlib.md5(path.read_bytes()).hexdigest()
        if md5 and digest != md5:
            changed.append(name)
        print(f"{name:34s} {'ok' if not md5 or digest == md5 else 'DIFFERS from the film'}")
    if changed:
        sys.exit(f"upstream changed {', '.join(changed)}: the result will not match the film exactly")


if __name__ == "__main__":
    main()

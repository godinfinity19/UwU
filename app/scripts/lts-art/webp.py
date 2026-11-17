"""The renders as the page serves them: WebP with alpha, at about two and a half times their largest drawn size.

    python -I app/scripts/lts-art/webp.py <renders dir> app/public/brand/lts

The sizes are the ones `art.tsx` declares (SIZES); a picture's plate is measured in fractions of the picture, so a
size change keeps `lts-art.json` true as long as the aspect stays.
"""
import sys
from pathlib import Path

from PIL import Image

SIZES = {'hero': (800, 600), 'stack': (560, 560), 'screen': (640, 480)}

renders, public = Path(sys.argv[1]), Path(sys.argv[2])
total = 0
for source in sorted(renders.glob('*.png')):
    piece = source.stem.split('-')[0]
    if piece not in SIZES:
        continue
    picture = Image.open(source).convert('RGBA').resize(SIZES[piece], Image.LANCZOS)
    target = public / f'{source.stem}.webp'
    picture.save(target, 'WEBP', quality=86, method=6)
    total += target.stat().st_size
    print(f'{target.name:24} {picture.size}  {target.stat().st_size / 1024:.1f} KB')
print(f'total {total / 1024:.1f} KB')

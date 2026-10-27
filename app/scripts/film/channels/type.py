"""End-card type for CHANNELS: three transparent layers at 1920x804, set in IBM Plex Sans Arabic
(the brand's one face, Latin glyphs included), drawn at 3x and downsampled for clean edges.

Layout: the clay island (the mark) sits left of centre; the words stand to its right, left-aligned,
as the brand's horizontal lockup. Usage: python type.py <work_dir>/type
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

FONTS = Path(__file__).resolve().parent.parent / "assets"   # fetched by ../fetch_assets.py
W, H, SS = 1920, 804, 3
X = 0.585                      # left edge of the text block, as a fraction of the frame
INK, INK_600, BRAND_600 = (18, 17, 21), (85, 83, 92), (162, 82, 78)


def layer(items, path):
    img = Image.new("RGBA", (W * SS, H * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    for text, weight, size, y, colour, tracking in items:
        font = ImageFont.truetype(str(FONTS / f"IBMPlexSansArabic-{weight}.ttf"), size * SS)
        x = X * W * SS
        for ch in text:
            d.text((x, y * H * SS), ch, font=font, fill=colour + (255,), anchor="ls")
            x += font.getlength(ch) + tracking * size * SS
    img.resize((W, H), Image.LANCZOS).save(path)


def main(out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    layer([("UwUMat9", "SemiBold", 86, 0.475, INK, -0.01),
           ("ECO CONTROLLER", "SemiBold", 17, 0.545, INK_600, 0.12)], out / "type_lockup.png")
    layer([("Control the Eco.", "Regular", 36, 0.66, INK, -0.005)], out / "type_line.png")
    layer([("uwumat9.com", "Medium", 21, 0.745, BRAND_600, 0.04)], out / "type_url.png")
    print("type layers written to", out)


if __name__ == "__main__":
    main(sys.argv[1])

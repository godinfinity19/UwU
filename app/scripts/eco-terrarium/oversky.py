"""Composite a transparent render over an approximation of the site's sky: python3 oversky.py in.png out.png"""
import sys
import numpy as np
from PIL import Image

src = Image.open(sys.argv[1]).convert('RGBA')
w, h = src.size
y, x = np.mgrid[0:h, 0:w] / np.array([h, w])[:, None, None]
paper = np.array([0xF7, 0xF8, 0xFC], float)
bodies = [((0.15, 0.1), (0xC9, 0xDA, 0xF8)), ((0.9, 0.15), (0xE2, 0xD6, 0xFA)), ((0.85, 0.95), (0xFB, 0xDD, 0xCE)), ((0.1, 0.9), (0xD2, 0xEE, 0xEA))]
sky = np.tile(paper, (h, w, 1))
for (cx, cy), colour in bodies:
    d = np.sqrt((x - cx) ** 2 + (y - cy) ** 2)
    weight = np.clip(1 - d / 0.75, 0, 1) ** 2 * 0.85
    sky = sky * (1 - weight[..., None]) + np.array(colour, float) * weight[..., None]
fg = np.asarray(src, float)
alpha = fg[..., 3:4] / 255
out = fg[..., :3] * alpha + sky * (1 - alpha)
Image.fromarray(out.clip(0, 255).astype(np.uint8)).save(sys.argv[2])

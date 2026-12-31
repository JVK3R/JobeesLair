"""The home-screen background (make_home_art.py's pic0): the JL mark as a window onto the games, on black.

Each letter is a slanted wall of covers, laid where the letters show the most of every one of them: the J in full colour,
the L in the mark's own deep red. A solid edge in the logo's two reds holds the shape. `covers` is a folder of square
pictures named j_<n>.png and l_<n>.png, in the order they are handed out (the best seen places first).
"""
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

J = [(20, 4), (40, 4), (40, 46), (30, 60), (6, 60), (6, 40), (18, 40), (18, 48), (28, 48), (28, 16), (14, 16), (14, 10)]
L = [(52, 4), (64, 4), (64, 48), (92, 48), (84, 60), (52, 60)]
TILE, GAP, TILT = 15.5, 0.55, math.radians(-12)
CX, CY, SCALE = 1352, 432, 10.4  # where the mark's middle stands and a unit of its 96 x 64 box, on 1920 x 1080
EDGE = 0.95                      # the solid edge, down and to the right


def polygon(points, size, unit, dx=0.0, dy=0.0, q=2):
    k, w, h = SCALE * unit * q, size[0] * q, size[1] * q
    m = Image.new("L", (w, h))
    ImageDraw.Draw(m).polygon([((x - 48 + dx) * k + CX * unit * q, (y - 32 + dy) * k + CY * unit * q) for x, y in points], fill=255)
    return m.resize(size, Image.LANCZOS)


def cells(points):
    """The wall's offset that shows the most of the covers, and its cells, best seen first."""
    m = Image.new("L", (960, 640))
    ImageDraw.Draw(m).polygon([(x * 10, y * 10) for x, y in points], fill=1)
    ys, xs = np.nonzero(np.asarray(m))
    x, y, step = xs / 10, ys / 10, TILE + GAP
    u, v = x * math.cos(TILT) + y * math.sin(TILT), -x * math.sin(TILT) + y * math.cos(TILT)
    best = None
    for a in np.arange(0, 1, 0.05):
        for b in np.arange(0, 1, 0.05):
            keys, seen = np.unique(np.stack([np.floor(u / step + a), np.floor(v / step + b)]), axis=1, return_counts=True)
            score = float((seen.astype(float) ** 2).sum())
            if best is None or score > best[0]:
                order = np.argsort(-seen)
                best = (score, a, b, [(int(keys[0, i]), int(keys[1, i])) for i in order])
    return best[1:]


def wall(points, covers, size, unit):
    a, b, where = cells(points)
    k, step = SCALE * unit, TILE + GAP
    side = round(TILE * k)
    out = Image.new("RGB", size, (8, 7, 10))
    for n, (i, j) in enumerate(where):
        cover = covers[n % len(covers)].resize((side, side), Image.LANCZOS)
        u, v = (i - a) * step + step / 2, (j - b) * step + step / 2
        x, y = u * math.cos(TILT) - v * math.sin(TILT), u * math.sin(TILT) + v * math.cos(TILT)
        turned = cover.convert("RGBA").rotate(-math.degrees(TILT), Image.BICUBIC, expand=True)
        out.paste(turned, (round((x - 48) * k + CX * unit - turned.width / 2), round((y - 32) * k + CY * unit - turned.height / 2)), turned)
    return out


def picture(folder, size):
    unit = size[0] / 1920
    load = lambda which: [Image.open(f).convert("RGB") for f in sorted(Path(folder).glob(f"{which}_*.png"))]
    out = Image.new("RGB", size, (8, 7, 10))
    for points, which, edge, rim in ((L, "l", (112, 0, 4), (196, 14, 22)), (J, "j", (255, 30, 39), (255, 30, 39))):
        for step in np.linspace(EDGE, 0, 24):  # the edge, swept from the back to the face
            out.paste(tuple(int(c * (0.62 + 0.25 * (1 - step / EDGE))) for c in edge), (0, 0), polygon(points, size, unit, step, step))
        art = np.asarray(wall(points, load(which), (size[0] * 2, size[1] * 2), unit * 2).resize(size, Image.LANCZOS), np.float32)
        if which == "l":
            grey = art @ np.array([0.30, 0.55, 0.15], np.float32) / 255
            grey = np.clip((grey - 0.04) / 0.80, 0, 1)[..., None] ** 0.85
            art = np.array([30, 0, 3]) * (1 - grey) + np.array([236, 40, 44]) * grey
        else:
            art = np.clip((art - 128) * 1.06 + 130, 0, 255)
        face = polygon(points, size, unit)
        out.paste(Image.fromarray(art.clip(0, 255).astype("u1")), (0, 0), face)
        inner = face.resize((size[0] // 2, size[1] // 2)).filter(ImageFilter.MinFilter(3 if unit < 1.5 else 5)).resize(size, Image.BICUBIC)
        out.paste(rim, (0, 0), ImageChops.subtract(face, inner))
    return out

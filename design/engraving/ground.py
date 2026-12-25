"""Lift the paper out of a Goo photograph and leave the ink.

A plate is ink on a transparent ground. The page is the paper. A photograph
of an unprinted sheet is one exact colour, so each pixel's distance from it
is ink. Solid `book` ink is opaque. The colour under a partial alpha is
solved so that the plate laid on that paper gives the photograph back.
Needs Pillow and NumPy.
"""
from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

INKS = json.loads((Path(__file__).resolve().parent / 'colours.json').read_text())
PAPER, BOOK = [np.array([int(INKS[n][i:i + 2], 16) for i in (1, 3, 5)], dtype=float) for n in ('paper', 'book')]
# A level or two from the paper is not a line. Dropping it stays inside the tolerance.
CLEAR = 2
# The bench presses each touch a little differently, so solid ink reads a level or two pale.
SOLID = 2


def lift(photo):
    """RGBA of an RGB photograph, uint8."""
    pixel = photo.astype(float)
    away = PAPER - pixel
    # The least opaque colour that can still darken the paper this far, scaled to the ink.
    needed = (away / PAPER).max(-1)
    full = ((PAPER - BOOK - SOLID) / PAPER).max()
    alpha = np.ceil(np.clip(needed / full, 0, 1) * 255)
    alpha[np.abs(away).max(-1) <= CLEAR] = 0
    share = np.maximum(alpha, 1)[..., None] / 255
    colour = np.clip(np.rint(PAPER - away / share), 0, 255)
    colour[alpha == 0] = 0
    return np.dstack([colour, alpha]).astype('uint8')


def lay(plate, page=PAPER):
    """The plate on a page of one colour, uint8."""
    a = plate[..., 3:].astype(float) / 255
    return np.rint(plate[..., :3] * a + np.asarray(page, float) * (1 - a)).astype('uint8')


def cut(photograph, output):
    with Image.open(photograph) as im:
        photo = np.asarray(im.convert('RGB'))
    plate = lift(photo)
    error = np.abs(lay(plate).astype(int) - photo.astype(int)).max()
    if error > 2:
        raise SystemExit(f'The plate does not give its photograph back: {error} levels off')
    with output.open('xb') as f:
        Image.fromarray(plate).save(f, 'PNG')


if __name__ == '__main__':
    cut(Path(sys.argv[1]), Path(sys.argv[2]))

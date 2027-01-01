"""Cut a Goo photograph as a separation: how much ink is at each pixel.

A plate is ink on a transparent ground. The page is the paper. The colour of
every visible pixel is exactly one reading from colours.json: `book`, or the
plate's one spot ink. Alpha carries the tone. A thin film of `book` prints
green on the bench, and a one-ink plate must not, so the film's hue is dropped
and only its darkness is kept.

Density is the photograph's luma, 0 on bare paper and 1 on the solid ink.
The bench leaves a film one pixel wide on either side of a line. A line-block
curve holds that film back and leaves the line solid.

What cut() checks on the finished file:
- every visible pixel is one of the two inks, and bare paper is clear;
- laid on the paper, its luma is within 2 levels of the photograph's own luma
  taken through the curve. A spot darker than its solid ink, where `book` film
  lies over it, counts as solid.

Needs Pillow and NumPy.
"""
from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

INKS = {name: np.array([int(value[i:i + 2], 16) for i in (1, 3, 5)], dtype=float)
        for name, value in json.loads((Path(__file__).resolve().parent / 'colours.json').read_text()).items()}
PAPER, BOOK = INKS['paper'], INKS['book']
LUMA = np.array([.2126, .7152, .0722])
# The bench presses each touch a little differently. This much density is solid.
SOLID = .97
# At 2, film beside a line falls from .41 to .18, and film filling a one-pixel gap from .64 to .44.
CONTRAST = 2


def curve(density):
    return np.clip(density / SOLID, 0, 1) ** CONTRAST


def separate(photo, spot):
    """Which pixels are the spot ink, and the density of each in its own ink."""
    away = PAPER - photo
    def off(ink):
        """Distance from the straight line between the paper and an ink."""
        axis = PAPER - ink
        return np.linalg.norm(away - (away @ axis / (axis @ axis))[..., None] * axis, axis=-1)
    red = off(INKS[spot]) < off(BOOK)
    solid = np.where(red, (PAPER - INKS[spot]) @ LUMA, (PAPER - BOOK) @ LUMA)
    return red, np.clip(away @ LUMA / solid, 0, 1)


def lift(photo, spot='rust', tone=curve):
    """RGBA of an RGB photograph, uint8."""
    red, density = separate(photo.astype(float), spot)
    alpha = np.rint(tone(density) * 255)
    colour = np.where(red[..., None], INKS[spot], BOOK)
    colour[alpha == 0] = 0
    return np.dstack([colour, alpha]).astype('uint8')


def lay(plate, page=PAPER):
    """The plate on a page of one colour, uint8."""
    a = plate[..., 3:].astype(float) / 255
    return np.rint(plate[..., :3] * a + np.asarray(page, float) * (1 - a)).astype('uint8')


def check(plate, photo, spot):
    seen = plate[plate[..., 3] > 0][:, :3]
    if not ((seen == BOOK).all(-1) | (seen == INKS[spot]).all(-1)).all():
        raise SystemExit('A third ink on the plate')
    if plate[..., 3][(photo == PAPER).all(-1)].any():
        raise SystemExit('Ink on bare paper')
    red, density = separate(photo.astype(float), spot)
    ink = np.where(red, INKS[spot] @ LUMA, BOOK @ LUMA)
    wanted = PAPER @ LUMA + curve(density) * (ink - PAPER @ LUMA)
    error = np.abs(lay(plate) @ LUMA - wanted).max()
    if error > 2:
        raise SystemExit(f'The plate is not its photograph through the curve: {error:.1f} levels off')


def cut(photograph, output, spot='rust'):
    with Image.open(photograph) as im:
        photo = np.asarray(im.convert('RGB'))
    with output.open('xb') as f:
        Image.fromarray(lift(photo, spot)).save(f, 'PNG')
    with Image.open(output) as im:
        check(np.asarray(im), photo, spot)


if __name__ == '__main__':
    cut(Path(sys.argv[1]), Path(sys.argv[2]), *sys.argv[3:])

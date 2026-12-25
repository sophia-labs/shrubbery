"""Run an engraving on Goo or verify the art delivered with Sophia.

This file records the cutting plans. Prints, including the four small
optical masters, are made with the user's installed Goo studio. No Goo
runtime, archive of canvases or credentials is needed to build the app.
"""
from pathlib import Path
from hashlib import sha256
from subprocess import run
import argparse
import json
import sys

ROOT = Path(__file__).resolve().parent
WEB = ROOT.parents[1] / 'apps' / 'sophia-labs-site' / 'public'
APP = ROOT.parents[1] / 'apps' / 'organism'
LIB = ROOT.parents[1] / 'packages' / 'components' / 'src'
MARKS = {
    'pocket': 'square(256,0)',
    'owl': 'square(384,1)',
    'folio': 'square(448,2)',
    'keystone': 'square(1024,3)',
}
PLATES = {
    'keeper': 'observatory()',
    'keeper-night': 'observatory(night=True)',
    'yorick': 'yorick()',
    'yorick-night': 'yorick(night=True)',
    'post': 'field_post()',
    'post-night': 'field_post(night=True)',
    'swift': 'swift_post()',
    'swift-night': 'swift_post(night=True)',
    'shelves': 'shelves()',
    'shelves-night': 'shelves(night=True)',
    'quill': 'facing()',
    'quill-night': 'facing(night=True)',
    'meridian': 'meridian()',
    'lyre': 'lyre()',
    'lyre-night': 'lyre(night=True)',
    'gate': 'gate()',
    'gate-night': 'gate(night=True)',
    'thread': 'thread()',
    'thread-night': 'thread(night=True)',
    'orangery': 'orangery()',
    'orangery-night': 'orangery(night=True)',
}
# Each reduced cut has the same aspect ratio as its parent. Lossless: a lossy
# file is larger for line work and brings back stray hues.
SMALL = {
    'gate': (APP / 'src/engraving/gate.webp', 462),
    'gate-night': (APP / 'src/engraving/gate-night.webp', 462),
    'thread': (APP / 'src/engraving/thread.webp', 320),
    'thread-night': (APP / 'src/engraving/thread-night.webp', 320),
    'orangery': (LIB / 'orangery.webp', 410),
    'orangery-night': (LIB / 'orangery-night.webp', 410),
}
SHEETS = ['inks', *MARKS, *PLATES]


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def print_one(name):
    """Run in a fresh private studio directory. A name is never reused."""
    sheet = 'sophia-' + name
    require(not (Path('out') / sheet).exists(), 'Use an empty studio directory')
    if name == 'inks':
        from inks import MIXES, DEPTHS, SPACING
        studio = [sys.executable, '-m', 'paintings.studio']
        run([*studio, 'new', sheet, str(SPACING * len(MIXES)), str(SPACING * len(DEPTHS)),
             'carbon', 'green', 'ultramarine', 'ochre', 'red', 'yellow', 'sienna', 'white',
             '--seed', '212'], check=True)
        run([*studio, 'do', sheet, str(ROOT / 'inks.py'), '--by', 'Sophia',
             '--tape-frames', 'final'], check=True)
        run([*studio, 'replay', sheet], check=True)
    else:
        from paint import paint
        sources = (['mark'] if name in MARKS else
                   ['landscapes'] if name == 'keeper' else ['landscapes', 'ornaments'])
        paint(sheet, sources, MARKS.get(name) or PLATES[name], replay=True)
    work = Path('out') / sheet
    ck = (work / 'TIP').read_text().strip()
    photo = work / 'views' / (ck + '-photo.png')
    edition = json.loads((ROOT / 'register.json').read_text()).get(name, {})
    require(digest(photo) == edition.get('photograph'), 'Different photographic proof for ' + name)
    print(name, digest(photo))


def cut_one(name, output):
    """Lift the paper out of a print made by print_one, in the same directory."""
    image = Path('out') / ('sophia-' + name) / 'views' / '01-edition-photo.png'
    output.mkdir(exist_ok=True, parents=True)
    png = output / (name + '.png')
    webp = output / (name + '.webp')
    require(not any(p.exists() for p in [png, webp]), 'Output name in use')
    run([sys.executable, str(ROOT / 'ground.py'), str(image), str(png)], check=True)
    run(['cwebp', '-quiet', '-lossless', '-m', '6', '-q', '82', str(png), '-o', str(webp)], check=True)
    if name in SMALL:
        _, width = SMALL[name]
        run(['cwebp', '-quiet', '-lossless', '-resize', str(width), '0', '-m', '6', '-q', '100',
             str(png), '-o', str(output / (name + '-small.webp'))], check=True)


def verify():
    from colours import read_swatches
    from swatches import DIRECT, install
    from PIL import Image
    require(read_swatches(ROOT / 'impressions/inks.png') == DIRECT, 'Re-read the ink sheet')
    install()
    registry = json.loads((ROOT / 'register.json').read_text())
    require(list(registry) == SHEETS, 'Incomplete series')
    total = 0
    for name, proof in registry.items():
        total += proof['impressions']
        for rel, checksum in proof['files'].items():
            f = ROOT.parents[1] / rel
            require(digest(f) == checksum, 'Asset changed ' + str(f))
            with Image.open(f) as im:
                w, h = im.size
                a, b = proof['sheet']
                require(abs(w * b / a - h) < 1, 'Wrong proportions for ' + rel)
                if name in PLATES:
                    require(im.mode == 'RGBA' and im.getextrema()[-1] == (0, 255),
                            'Not ink on a clear ground: ' + rel)
                im.verify()
        require(proof['files'], 'No impression delivered for ' + name)
    for name in ['favicon.svg', 'favicon.ico', 'favicon-32.png', 'apple-touch-icon.png', 'sophialabslogo.png']:
        require(digest(WEB / name) == digest(APP / 'public' / name), 'Publisher and app disagree on ' + name)
    print(len(registry), 'sheets,', total, 'brush impressions')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    action = cli.add_mutually_exclusive_group()
    action.add_argument('--print', dest='name', choices=SHEETS)
    action.add_argument('--cut', choices=PLATES)
    cli.add_argument('--output', type=Path, default=Path('cuts'))
    args = cli.parse_args()
    if args.name:
        print_one(args.name)
    elif args.cut:
        cut_one(args.cut, args.output)
    else:
        verify()

"""A flat proof of a drawing, in a second or two, without the Goo bench.

It rasterises the separations exactly as the press will cut them and fills each
with its dry-sheet reading from colours.json. Use it to judge a drawing; a print
still comes from catalogue.py. Needs numpy, scipy, shapely and Pillow.

    python3 design/engraving/proof.py keeper out.png          # a name from catalogue.py
    python3 design/engraving/proof.py 'square(256,0)' out.png # or any drawing expression
"""
from pathlib import Path
import json
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))


def draw(expression):
    from paint import file
    text = '\n\n'.join(file(name + '.py') for name in ['inks', 'colours', 'cuts', 'mark', 'landscapes', 'ornaments', 'press'])
    scope = {}
    exec(text + '\n\nplate = ' + expression + '\n', scope)
    return scope['plate'], scope['template']


def proof(expression, output, paper=True):
    from PIL import Image
    import numpy as np
    plate, template = draw(expression)
    ids, names = template(plate)
    inks = json.loads((ROOT / 'colours.json').read_text())
    table = np.array([[int(inks[n][i:i + 2], 16) for i in (1, 3, 5)] for n in names], dtype='uint8')
    Image.fromarray(table[ids]).save(output)
    used = {n: int((ids == i).sum()) for i, n in enumerate(names)}
    total = ids.size
    print(plate.width, plate.height, ' '.join(f'{n}:{100 * c / total:.1f}%' for n, c in sorted(used.items(), key=lambda kv: -kv[1])))


if __name__ == '__main__':
    from catalogue import MARKS, PLATES
    name, output = sys.argv[1], sys.argv[2]
    proof(MARKS.get(name) or PLATES.get(name) or name, output)

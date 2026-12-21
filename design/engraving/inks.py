"""Sophia • the printer's sample book.

Run the sample sheet on the Goo bench. Read the centre of each dried impression
under the studio's diffuse illuminant. We use the same inks on the large plates.
The swatch grid is deliberately kept independent of layouts and theme names.
"""

MIXES = {
    'lamp': {'carbon': 1},
    'night': {'green': 8, 'ultramarine': 7, 'carbon': 7},
    'pine': {'green': 9, 'ultramarine': 5, 'carbon': 2},
    'deep': {'green': 6, 'ultramarine': 8, 'carbon': 2},
    'blue': {'green': 4, 'ultramarine': 9, 'carbon': 1},
    'copper': {'green': 10, 'ultramarine': 7, 'white': 1},
    'verdigris': {'green': 11, 'ultramarine': 8, 'white': 4},
    'wash': {'green': 10, 'ultramarine': 8, 'white': 28},
    'mist': {'green': 3, 'ultramarine': 3, 'white': 43},
    'sky': {'green': 3, 'ultramarine': 6, 'white': 1},
    'reed': {'ochre': 5, 'green': 7, 'white': 1, 'ultramarine': 4},
    'brick': {'sienna': 10, 'carbon': 1, 'red': 4},
    'wax': {'sienna': 3, 'red': 7},
    'saffron': {'yellow': 9, 'red': 2},
    'brass': {'ochre': 6, 'yellow': 6, 'red': 1},
    'honey': {'yellow': 13, 'ochre': 3, 'red': 2, 'white': 1},
    'leaf': {'yellow': 12, 'red': 2, 'white': 7},
    'vellum': {'ochre': 1, 'yellow': 1, 'white': 21},
    'flax': {'sienna': 1, 'ochre': 2, 'white': 35},
    'paper': {},
}
DEPTHS = [.012, .02, .035, .05, .075, .115, .18, .27, .41, .62, .94]
SPACING = 22

def fill_brush(canvas, brush, width, ink, volume):
    mix = MIXES[ink]
    brush = brush(canvas, width, bristles=1, exchange=1, drag=0, plough=0)
    brush.charge({k: volume * v / sum(mix.values()) for k, v in mix.items()})
    return brush

def sample(canvas, brush):
    for i, name in enumerate(MIXES):
        if name == 'paper':
            continue
        nib = fill_brush(canvas, brush, 18, name, 8000)
        for j, thickness in enumerate(DEPTHS):
            nib.touch(i*SPACING+11, j*SPACING+11, 1, 0, 1, thickness)
    canvas.step()

if 'cv' in globals():
    sample(cv, Brush)

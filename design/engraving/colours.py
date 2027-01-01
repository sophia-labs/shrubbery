"""The shop's ink names, recipes and metered dry thickness."""
from inks import MIXES, DEPTHS, SPACING
import json

FORMULAE = {
    'ink': ('night',7), 'book': ('pine',7), 'nocturne': ('deep',7),
    'umber': ('lamp',6), 'slate': ('deep',5), 'reed': ('copper',2),
    'lichen': ('copper',4), 'patina': ('copper',6), 'jade': ('pine',5),
    'lapis': ('deep',4), 'sky': ('sky',2), 'cloud': ('mist',2),
    'foam': ('wash',1), 'paper': ('paper',0), 'parchment': ('flax',1),
    'leather': ('flax',8), 'linen': ('flax',4), 'blush': ('brick',0),
    'seal': ('brick',6), 'rust': ('brick',5), 'red': ('wax',6),
    'amber': ('saffron',4), 'light': ('leaf',5), 'bronze': ('brass',8),
    'wheat': ('honey',2), 'nacre': ('vellum',3), 'oat': ('brass',0),
    'zinc': ('night',4), 'tin': ('night',3), 'fog': ('night',1),
    'blue': ('blue',6), 'sea': ('deep',2),
}

def read_swatches(path):
    from PIL import Image
    with Image.open(path) as sheet:
        if sheet.size != (SPACING * len(MIXES), SPACING * len(DEPTHS)):
            raise ValueError('Use the diffuse photograph of the whole ink sheet')
        return {name:'#%02x%02x%02x' % sheet.getpixel(
            (list(MIXES).index(ink)*SPACING+SPACING//2, index*SPACING+SPACING//2)
        ) for name,(ink,index) in FORMULAE.items()}

if __name__=='__main__':
    import sys
    print(json.dumps(read_swatches(sys.argv[1]),indent=2))

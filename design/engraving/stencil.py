"""Cut the perimeter to the same drawing as a trusted Goo passage.

Separate from the printer. The stock inside the drawing, where impress()
uses no ink, is still paper. Do not colour-key the entire background.
"""
from pathlib import Path
import sys


def cut(script, output):
    source, marker, rest=script.read_text().rpartition('\nimpress(cv, Brush, plate)')
    if not marker or rest.strip(): raise ValueError('Not an engraving passage')
    bench={}
    exec(source,bench)
    drawing=bench['plate']
    drawing.layers=[('stock',s) for ink,s in drawing.layers]
    solid,_=bench['template'](drawing)
    with output.open('xb') as writer:
        writer.write((solid*255).tobytes())


if __name__=='__main__':
    cut(Path(sys.argv[1]),Path(sys.argv[2]))

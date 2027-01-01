"""Prepare and run an independent, replayable drawing on the Goo bench."""
from pathlib import Path
from subprocess import run
import json,sys,os,hashlib,re
from inks import MIXES
from colours import FORMULAE

ROOT=Path(__file__).resolve().parent

def file(path):
    src=(ROOT/path).read_text()
    src=src.split("if __name__==")[0].split("if 'cv' in globals()")[0]
    return '\n'.join(line for line in src.splitlines() if not line.startswith(('from inks import','from cuts import','from mark import','from landscapes import','from ornaments import')))

def paint(sheet,sources,drawing,replay=False):
    text='\n\n'.join(file(path+'.py') for path in ['inks','colours','cuts',*sources,'press'])
    text+='\n\nplate = '+drawing+'\n'
    scope={}
    exec(text,scope)
    plate=scope['plate']
    pigments=sorted({p for key,_ in plate.layers for p in MIXES[FORMULAE[key][0]]})
    text+='impress(cv, Brush, plate)\n'
    directory=Path('passages')/sheet
    directory.mkdir(mode=0o700,parents=True)
    subject=directory/'edition.py'
    with subject.open('x') as output:
        output.write(text)
    def bench(*args):
        run([sys.executable,'-m','paintings.studio',*args],check=True)
    bench('new',sheet,str(plate.width),str(plate.height),*pigments,'--seed','1857')
    bench('do',sheet,str(subject),'--by','Sophia','--tape-frames','final')
    records=Path('out')/sheet
    ck=(records/'TIP').read_text().strip()
    meta=json.loads((records/'ck'/(ck+'.json')).read_text())
    assert meta['residual']<=1e-9 and meta['capped']==0
    if replay: bench('replay',sheet)
    src=records/'views'/(ck+'-photo.png')
    print(src,hashlib.sha256(src.read_bytes()).hexdigest(),flush=True)

if __name__=='__main__':
    paint(sys.argv[1],sys.argv[2].split(','),sys.argv[3], '--replay' in sys.argv)

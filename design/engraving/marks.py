"""Export optical marks from the same cuts as the Goo impressions.

On a Mac, supply the web directory produced by shell/make-icon.swift.
The public PNG files and the embedded reader's two marks are Goo prints.
The SVG favicons use the smallest cutting plan, scalable on high DPI screens.
"""
from pathlib import Path
import re,json,sys,base64,subprocess
from mark import square

HERE=Path(__file__).resolve().parent
APPS=HERE.parents[1]/'apps'
APP=APPS/'organism'
SITE=APPS/'sophia-labs-site'
PALETTE=json.loads((HERE/'colours.json').read_text())


def svg(size=96,detail=0):
    return square(size,detail).svg(PALETTE,clip=size*.21875,precision=size*.00185).replace('>', '><title>Sophia</title>', 1)


def sync(path,content):
    data=content if isinstance(content,bytes) else content.encode()
    if not path.exists() or path.read_bytes()!=data:
        if '--write' not in sys.argv:raise SystemExit('Stale '+str(path))
        path.write_bytes(data)


def u(data,mime):
    return 'data:image/'+mime+';base64,'+base64.b64encode(data).decode()


def publish(web):
    for app in [APP,SITE]:
        dest=app/'public'
        sync(dest/'favicon.svg',svg())
        for name in ['apple-touch-icon.png','favicon.ico']:
            sync(dest/name,(web/name).read_bytes())
        sync(dest/'favicon-32.png',(web/'sophia-32.png').read_bytes())
        sync(dest/'sophialabslogo.png',(web/'sophia-64.png').read_bytes())

    # The portable ZIP may never look for another file. This goes into both
    # the web reader and the offline reader without separate fetches.
    icon=u((web/'sophia-16.png').read_bytes(),'png')
    tile=subprocess.check_output(['cwebp','-quiet','-lossless','-z','9',str(web/'sophia-64.png'),'-o','-'])
    uri=u(tile,'webp')
    module=HERE.parents[1]/'packages/components/src/sophia-impression.ts'
    sync(module,"// Goo print from design/engraving/marks.py. Shared by the component library.\n"
                +"export const owl = '"+uri+"'\n")
    page=APP/'try/index.html'
    template=page.read_text()
    link=f'<link rel="icon" type="image/png" href="{icon}">'
    if 'rel="icon"' in template:
        template=re.sub(r'<link rel="icon" [^>]*>',link,template)
    else:
        template=template.replace('    <title>',f'    {link}\n    <title>')
    template=re.sub(r'(<a href="https://sophia-labs.com/">)(?:<svg .*?</svg>|<img [^>]*>)',
          rf'\1<img src="{uri}" alt="" width="30" height="30">',template)
    if uri not in template:raise ValueError('Missing header mark')
    sync(page,template)


if __name__=='__main__':
    import argparse
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('web',type=Path)
    cli.add_argument('--write',action='store_true',help='update the delivered icons')
    opts=cli.parse_args()
    if not (opts.web/'apple-touch-icon.png').is_file():cli.error('Missing web icon directory')
    publish(opts.web)

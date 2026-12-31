"""Render the link preview from a local build with Playwright Chromium.

Run share.py <built site directory> <preview directory>. The regular website
build neither downloads a browser nor needs these drawing tools.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
import sys
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
root,output=map(Path,sys.argv[1:3])
output.mkdir(parents=True,exist_ok=True)
s=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(root)))
Thread(target=s.serve_forever,daemon=True).start()
with sync_playwright() as pw:
 b=pw.chromium.launch(args=["--disable-features=RenderDocument"])
 p=b.new_page(viewport={'width':1200, 'height':630},color_scheme='light')
 p.goto(f"http://127.0.0.1:{s.server_port}/",timeout=120000)
 p.evaluate('''() => {
   const top = document.querySelector('.bar')
   top.replaceChildren(top.querySelector('.wordmark'))
   const cover = document.querySelector('.hero')
   cover.querySelectorAll('.lede, .buttons, .small').forEach(el => el.remove())
   document.body.replaceChildren(top, cover)
 }''')
 p.add_style_tag(content="""
   .bar, .hero {width:1088px; margin-inline:auto}
   .bar {min-height:108px}
   .bar .wordmark {font-size:40px}
   .hero {flex:1; padding:0; border-bottom:5px solid; margin-bottom:50px}
   .kicker {font-size:15px}
   .hero h1 {font-size:92px}
 """)
 p.evaluate('document.fonts.ready')
 assert p.locator('h1').bounding_box()['height'] < 180
 assert p.locator('.folio').bounding_box()['width'] > 400
 p.screenshot(path=str(output/'keeper.png'))
 p.close()
 b.close()
s.shutdown()

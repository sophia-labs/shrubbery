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
 const bar=document.querySelector('.wordmark')
 const intro=document.querySelector('.invitation')
 intro.querySelector('.lede').remove()
 intro.querySelector('.buttons').remove()
 intro.querySelector('.small').remove()
 document.body.replaceChildren(bar,intro,document.querySelector('.keeper'))
 }''')
 p.add_style_tag(content="""
 body { display:grid; margin:0; width:1200px; height:630px; background-color:var(--mn-ref-goo-paper);
   color:var(--mn-ref-goo-book); grid-template-columns:525px 563px; grid-template-rows:1fr 48px 43px 215px 1fr;
   padding:0 56px; position:relative }
 body::after { content:''; pointer-events:none;position:absolute;inset:15px; border:2px solid var(--mn-ref-goo-book);outline:1px solid var(--mn-ref-goo-bronze);outline-offset:5px; }
 body > .wordmark { position:relative;display:flex;align-items:center;gap:14px; grid-area:2/1;
   font:600 32px/1 var(--mn-font-prose);letter-spacing:-.04em;text-decoration:none;color:var(--mn-ref-goo-book) }
 .wordmark img {width:48px;height:48px}
 .wordmark::after { content:''; height:1px; background:currentColor; flex:1; margin:0 17px 0 6px; opacity:.64 }
 .invitation { grid-area:4/1; text-align:left;align-self:start }
 .invitation h1 {font:490 62px/1.12 var(--mn-font-prose);letter-spacing:-.048em;word-spacing:.035em; margin:0; }
 .invitation h1 em {color:var(--mn-ref-goo-jade);display:block; font-weight:418}
 .kicker {font-size:13px; margin:0 0 23px}
 .keeper {grid-area:1/2/6/3;align-self:center;width:100%}
 """)
 p.evaluate('document.fonts.ready')
 assert p.locator('h1').bounding_box()['height']<150
 p.screenshot(path=str(output/'keeper.png'))
 p.close()
 b.close()
s.shutdown()

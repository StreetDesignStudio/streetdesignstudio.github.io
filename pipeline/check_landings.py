"""Landing pages and page tools, checked in a phone-sized browser on the built site.

  - no landing is wider than the screen or longer than its budget (in screens)
  - pages with two or more sections carry the section bar, and their sections open and close
  - every CAD page carries the CAD Store band
  - pages that offer downloads carry a working filter
  - the CAD Store home carries the sign search and every whole-library download
"""
import os
import sys
from contextlib import closing
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from selenium import webdriver

BASE = ''
WIDTH, HEIGHT = 390, 844
# route: most screens tall when first opened on a phone
BUDGET = {'': 3, 'guides/': 3, 'topics/': 3, 'tools/': 4, 'cad/': 4, 'cities/': 6, 'markings/': 6,
          'regions/ladot/': 6, 'regions/caltrans/': 6, 'details/': 14, 'regions/': 5, 'topics/bikeways/': 5, 'signs/': 40, 'markings/cad/': 5,
          'signals/cad/': 5, 'markings/line-types/': 5}
CAD = ['cad/', 'signs/cad/', 'markings/cad/', 'signals/cad/', 'markings/line-types/']
FILES = ['cad/', 'markings/cad/', 'signals/cad/', 'signs/r3-7/']


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


fails = []
with TemporaryDirectory() as temp:
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(Path('dist').resolve())))
    Thread(target=server.serve_forever, daemon=True).start()
    root = f'http://127.0.0.1:{server.server_port}{BASE}/'
    opts = webdriver.ChromeOptions()
    if os.getenv('CHROME_BIN'):
        opts.binary_location = os.environ['CHROME_BIN']
    for arg in ('--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'):
        opts.add_argument(arg)
    opts.add_experimental_option('mobileEmulation', {'deviceMetrics': {'width': WIDTH, 'height': HEIGHT, 'pixelRatio': 1}})
    with closing(webdriver.Chrome(options=opts)) as d:
        d.set_script_timeout(30)

        def load(route):
            d.get(root + route)
            d.execute_async_script("const done=arguments[0];document.fonts.ready.then(()=>requestAnimationFrame(()=>setTimeout(done,400)))")

        for route, screens in BUDGET.items():
            load(route)
            wide, tall, secs, nav = d.execute_script(
                "return [document.documentElement.scrollWidth, document.documentElement.scrollHeight,"
                "document.querySelectorAll('details.page-sec').length, !!document.querySelector('.page-nav')]")
            if wide > WIDTH + 1:
                fails.append(f'{route or "home"}: {wide}px wide on a {WIDTH}px screen')
            if tall > screens * HEIGHT:
                fails.append(f'{route or "home"}: {tall / HEIGHT:.1f} screens tall, budget {screens}')
            if secs >= 2 and not nav:
                fails.append(f'{route}: sections without the section bar')
            if secs >= 2:
                ok = d.execute_script(
                    "const s=document.querySelectorAll('details.page-sec');const last=s[s.length-1];const was=last.open;"
                    "last.querySelector('summary').click();const now=last.open;last.querySelector('summary').click();return was!==now")
                if not ok:
                    fails.append(f'{route}: a section does not open and close')
        for route in CAD:
            load(route)
            if not d.execute_script("const b=document.querySelector('.cad-store');return !!b && /CAD Store/i.test(b.textContent) && !!b.querySelector('[aria-current=page]')"):
                fails.append(f'{route}: no CAD Store band with the current department marked')
        load('cad/')
        find, whole = d.execute_script(
            "return [!!document.querySelector('form.cad-hub-find[action$=\"/signs/cad/\"] input[name=q]'),"
            "document.querySelectorAll('a[download][href$=\"master.dwg\"], a[download][href$=\"LIBRARY.dwg\"]').length]")
        if not find:
            fails.append('cad/: no sign search on the Store home')
        if whole < 6:
            fails.append(f'cad/: {whole} whole-library downloads on the Store home, expected 6')
        for route in FILES:
            load(route)
            result = d.execute_script(
                "const i=document.querySelector('.dl-filter input');if(!i)return 'no filter';"
                "const count=()=>document.querySelector('.dl-count').textContent;const before=count();"
                "i.value='zzzz-no-such-file';i.dispatchEvent(new Event('input',{bubbles:true}));const none=count();"
                "i.value='';i.dispatchEvent(new Event('input',{bubbles:true}));"
                "return /^0 of/.test(none) && count()===before ? 'ok' : 'filter does not narrow: '+before+' / '+none")
            if result != 'ok':
                fails.append(f'{route}: {result}')
    server.shutdown()
for line in fails:
    print('FAIL', line)
if fails:
    sys.exit(1)
print(f'{len(BUDGET)} landings within their phone budgets; section bar, CAD Store band and file filters work.')

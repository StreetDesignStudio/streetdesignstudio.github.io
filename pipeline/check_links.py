"""Check local document, asset and fragment destinations after the Pages build."""
import json
import re
import time
from collections import defaultdict
from html import unescape
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

def check_project_url(url):
    request = Request(url, method='HEAD', headers={'User-Agent': 'StreetDesignStudio-link-check'})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=20) as response:
                if response.status != 200:
                    raise ValueError('HTTP ' + str(response.status))
            return
        except (URLError, TimeoutError) as error:
            if isinstance(error, HTTPError):
                error.close()
                if error.code not in {408, 429, 500, 502, 503, 504}:
                    raise
            if attempt == 2:
                raise
            print(f'Retrying live project link {url} after {error}')
            time.sleep(2 ** attempt)


root = Path('dist')
base = '/'
origin = 'https://streetdesignstudio.github.io'
pages = sorted(root.rglob('*.html'))
if not pages: raise SystemExit('Build the site before checking links.')
ids, refs = {}, defaultdict(set)
remote_refs = defaultdict(set)
# The map snapshot and media shards are separate Pages projects on this origin.
# Check their live responses instead of looking for their files inside dist/.
separate_projects = ('/streetdesign-map-data/', '/streetdesign-media-1/', '/streetdesign-media-2/')
for path in pages:
    source = base + path.relative_to(root).as_posix().removesuffix('index.html')
    body = path.read_text()
    ids[source] = set(unescape(v) for v in re.findall(r'\s(?:id|name)="([^"]+)"', body))
    for url in set(re.findall(r'\s(?:href|src)="([^"]+)"', body)):
        if url.startswith(('https:', 'http:')) and not url.startswith(origin+base):continue
        full = urlsplit(urljoin(origin+source, unescape(url)))
        if full.netloc == 'streetdesignstudio.github.io' and full.path.startswith(base):
            if full.path.startswith(separate_projects):
                remote_refs[origin + full.path].add(source)
            else:
                refs[(unquote(full.path),unquote(full.fragment))].add(source)
for name in ('details','lookup','checks','previews','signs-index'):
    for url in set(re.findall(r'"('+base+r'[^"]*)"',(root/f'data/{name}.json').read_text())):
        u=urlsplit(url);refs[(unquote(u.path),unquote(u.fragment))].add('data/'+name)
bad=[]
for (url,anchor),sources in refs.items():
    dest=root/url.removeprefix(base)
    route=url.removesuffix('index.html')
    if route not in ids:route=route.rstrip('/')+'/'
    if not dest.is_file() and not (root/(str(dest.relative_to(root)).rstrip('/')+'.html')).is_file() and route not in ids or (anchor and route in ids and anchor not in ids[route] and not anchor.startswith(':~:text=')):
        bad.append((url+'#'+anchor,sorted(sources)[0]))
for target,source in bad[:50]: print(target,'from',source)
for url, sources in sorted(remote_refs.items()):
    try:
        check_project_url(url)
    except (HTTPError, URLError, TimeoutError, ValueError) as error:
        bad.append((url, sorted(sources)[0]))
        print(url, 'from', sorted(sources)[0], 'failed live project check:', str(error))
print(f'{len(remote_refs)} links checked against separately published projects')
print(f'{len(pages)} HTML pages, {len(bad)} missing destinations')
raise SystemExit(bool(bad))

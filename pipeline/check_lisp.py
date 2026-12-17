from concurrent.futures import ThreadPoolExecutor
import hashlib,subprocess,re,urllib.request,zipfile,io
origin='https://streetdesignstudio.github.io'
def fetch(url):
    return urllib.request.urlopen(origin+url,timeout=16).read()
page=fetch('/cad/autolisp/').decode()
paths=sorted(set(re.findall(r'(?:href|src)="(/(?:(?:streetdesign-media-2/)?downloads/autolisp/|cad/autolisp/ill/)[^"]+)"',page)))
refs={line.split('\t')[1][6:]:line.split()[2] for line in subprocess.check_output(['git','ls-tree','-r','HEAD','public/downloads/autolisp','public/cad/autolisp/ill'],text=True).splitlines()}
def check(path):
    for attempt in range(3):
        try:
            data=fetch(path)
            digest=hashlib.sha1(f'blob {len(data)}\0'.encode()+data).hexdigest()
            if path.endswith('.zip'):
                with zipfile.ZipFile(io.BytesIO(data)) as z:
                    assert z.testzip() is None
                    if path.endswith('ALL-SUITES.zip'):print('all suites archive',len(z.namelist()),'entries')
            if digest!=refs.get(path.removeprefix('/streetdesign-media-2')):return (path,'bytes differ',len(data))
            return
        except Exception as e:
            if attempt==2:return (path,str(e))
print('total',len(paths),'files',flush=True)
with ThreadPoolExecutor(8) as pool:
    failures=list(filter(None,pool.map(check,paths)))
print(len(failures),'failures',failures[:12])

assert len(paths)==275 and not failures
